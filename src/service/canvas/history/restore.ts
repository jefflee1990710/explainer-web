import { ObjectId, type ClientSession, type Filter, type UpdateFilter } from 'mongodb';
import { runningFlows } from '@/service/canvas/core/active-flows';
import type { CanvasProject } from '@/model/canvas';
import type { CanvasHistorySource, CanvasRevisionFailure, CanvasRevisionView } from '@/model/canvas-history';
import { canvasJobsCollection, canvasProjectsCollection } from '@/dao/canvas';
import type { CanvasJob } from '@/model/canvas';
import { motionOutputType } from '../catalog/motion-models';
import { canvasRevisionsCollection, updateCanvasWithHistory, withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { authorizeResourceEdits, type CanvasResourceGrant } from '@/service/canvas/sharing/resources';
import { ownsCanvasResource } from '@/service/canvas/sharing/resource-records';
import { planCanvasRevision, revisionViewFromGraph, type RestoredCanvasGraph, type RevisionStep } from '@/service/canvas/history/reconstruct';

type VersionedProject = CanvasProject & { historyVersion?: number };
type ProjectStore = {
  findOne: (filter: object, options?: { session?: ClientSession }) => Promise<VersionedProject | null>;
};
type RevisionStore = {
  find: (filter: object, options?: { session?: ClientSession }) => { toArray: () => Promise<RevisionStep[]> };
};
export type CanvasHistoryDeps = {
  projects: () => Promise<ProjectStore>;
  artworkJobs?: (canvasId: ObjectId, urls: string[], session: ClientSession) => Promise<Pick<CanvasJob, 'modelId' | 'outputUrl' | 'motionArtwork'>[]>;
  revisions: () => Promise<RevisionStore>;
  write: (filter: Filter<CanvasProject>, update: UpdateFilter<CanvasProject>, actor: string, source: CanvasHistorySource, session: ClientSession) => Promise<CanvasProject | null>;
  owns: (kind: CanvasResourceGrant['kind'], id: string, actor: string) => Promise<boolean>;
  transact: <T>(work: (session: ClientSession) => Promise<T>) => Promise<T>;
};
type PlanResult = { ok: true; view: CanvasRevisionView; project: VersionedProject; graph: RestoredCanvasGraph } | { ok: false; reason: CanvasRevisionFailure };

const defaults: CanvasHistoryDeps = {
  projects: () => canvasProjectsCollection() as Promise<ProjectStore>,
  revisions: () => canvasRevisionsCollection() as Promise<RevisionStore>,
  artworkJobs: async (canvasId, urls, session) => (await canvasJobsCollection()).find({
    canvasId, status: 'completed', outputUrl: { $in: urls }, motionArtwork: { $exists: true },
  }, { session, projection: { modelId: 1, outputUrl: 1, motionArtwork: 1 } }).toArray(),
  write: updateCanvasWithHistory,
  owns: ownsCanvasResource,
  transact: (work) => withCanvasHistoryTransaction(work),
};

function isBusy(project: CanvasProject): boolean {
  if (runningFlows(project).length) return true;
  return project.nodes.some((node) => node.data.status === 'queued' || node.data.status === 'running' || node.data.toolParams?.planStatus === 'planning');
}

async function loadPlan(userId: string, canvasId: string, version: number, deps: CanvasHistoryDeps, purpose: 'preview' | 'restore', session?: ClientSession): Promise<PlanResult> {
  if (!ObjectId.isValid(canvasId)) return { ok: false, reason: 'not_found' };
  const projects = await deps.projects();
  const filter = { _id: new ObjectId(canvasId), ...canvasMemberFilter(userId) };
  const project = await projects.findOne(filter, session ? { session } : undefined);
  if (!project) return { ok: false, reason: 'not_found' };
  const currentVersion = project.historyVersion ?? 1;
  const steps = version >= currentVersion ? [] : await (await deps.revisions()).find(
    { canvasId: project._id, version: { $gt: version, $lte: currentVersion } },
    session ? { session } : undefined,
  ).toArray();
  // Membership can be revoked while the revisions are read.
  if (!await projects.findOne(filter, session ? { session } : undefined)) return { ok: false, reason: 'not_found' };
  const plan = planCanvasRevision(project, currentVersion, version, steps, purpose);
  if (!plan.ok) return plan;
  return { ok: true, project, graph: plan.graph, view: revisionViewFromGraph(version, currentVersion, plan.graph) };
}

// Bind assistant history to the authorized turn snapshot. Never apply a historical graph here.
export async function readAgentRevision(userId: string, canvasId: string, currentVersion: number, version: number, deps = defaults) {
  if (!Number.isSafeInteger(version) || version < 1 || version >= currentVersion) return null;
  const plan = await loadPlan(userId, canvasId, version, deps, 'preview');
  if (!plan.ok || (plan.project.historyVersion ?? 1) !== currentVersion) return null;
  return { previous: plan.graph, current: plan.project };
}

export async function previewCanvasRevision(userId: string, canvasId: string, version: number, deps: CanvasHistoryDeps = defaults): Promise<{ ok: true; view: CanvasRevisionView } | { ok: false; reason: CanvasRevisionFailure }> {
  const plan = await loadPlan(userId, canvasId, version, deps, 'preview');
  return plan.ok ? { ok: true, view: plan.view } : plan;
}

// The live graph becomes that version's editable picture and is stored as a new revision.
export async function restoreCanvasRevision(userId: string, canvasId: string, version: number, deps: CanvasHistoryDeps = defaults): Promise<{ ok: true; project: CanvasProject } | { ok: false; reason: CanvasRevisionFailure }> {
  try {
    return await deps.transact(async (session) => {
      const plan = await loadPlan(userId, canvasId, version, deps, 'restore', session);
      if (!plan.ok) return plan;
      if (isBusy(plan.project)) return { ok: false, reason: 'running' };
      if (plan.view.current) return { ok: false, reason: 'current' };
      let grants: CanvasResourceGrant[];
      try {
        grants = await authorizeResourceEdits(plan.project.nodes, plan.graph.nodes, plan.project.resourceGrants ?? [], userId, deps.owns);
      } catch (error) {
        if (error instanceof Error && error.message.includes('私人資源')) return { ok: false, reason: 'forbidden' };
        throw error;
      }
      // Revision diffs exclude private scenes. Rehydrate only the actual rendered files.
      const urls = plan.graph.nodes.flatMap(({ type, data }) =>
        type === 'model' && data.outputUrl && motionOutputType(data.modelId ?? '') ? [data.outputUrl] : []);
      if (urls.length && deps.artworkJobs) {
        const jobs = await deps.artworkJobs(plan.project._id, urls, session);
        for (const { type, data } of plan.graph.nodes) {
          if (type !== 'model' || !data.outputUrl) continue;
          const job = jobs.find(item => item.outputUrl === data.outputUrl && item.modelId === data.modelId);
          if (job?.motionArtwork) data.motionArtwork = job.motionArtwork;
        }
      }
      const updatedAt = new Date(Math.max(Date.now(), plan.project.updatedAt.getTime() + 1));
      const saved = await deps.write({
        _id: plan.project._id,
        ...canvasMemberFilter(userId),
        historyVersion: plan.project.historyVersion ?? { $exists: false },
        updatedAt: plan.project.updatedAt,
        nodes: plan.project.nodes,
        activeFlowRun: plan.project.activeFlowRun ?? { $exists: false },
        parallelFlowRuns: plan.project.parallelFlowRuns ?? { $exists: false },
      }, {
        $set: { title: plan.graph.title, nodes: plan.graph.nodes, edges: plan.graph.edges, groups: plan.graph.groups, resourceGrants: grants, updatedAt },
        $unset: { agentUndo: '', activeFlowRun: '', parallelFlowRuns: '' },
      }, userId, 'restore', session);
      return saved ? { ok: true, project: saved } : { ok: false, reason: 'conflict' };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('version conflict')) return { ok: false, reason: 'conflict' };
    throw error;
  }
}
