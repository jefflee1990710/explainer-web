'use server';

import { ObjectId } from 'mongodb';
import { canvasJobsCollection, canvasProjectsCollection } from '@/dao/canvas';
import { updateCanvasWithHistory } from '@/dao/canvas-revisions';
import { serializeCanvasProject } from '@/presentation/serialize/canvas';
import { requireAppUser } from '@/service/auth';
import { generationIdentity, restoreGenerationNodes } from '@/service/canvas/history/generation';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { notifyGraphSaved } from '@/service/canvas/use-cases/notify-graph-saved';

async function loadCanvas(canvasId: string) {
  const { clerkUserId } = await requireAppUser();
  if (typeof canvasId !== 'string' || !ObjectId.isValid(canvasId)) return null;
  const filter = { _id: new ObjectId(canvasId), ...canvasMemberFilter(clerkUserId) };
  const project = await (await canvasProjectsCollection()).findOne(filter);
  return project && { project, filter, clerkUserId };
}

export async function listGenerationMatches(canvasId: string, nodeId: string) {
  const context = await loadCanvas(canvasId);
  if (!context) return [];
  const { project, filter } = context;
  const node = project.nodes.find(n => n.id === nodeId);
  const key = node && generationIdentity(node, project.nodes, project.edges);
  if (!node || !key) return [];
  const jobs = await (await canvasJobsCollection()).find({
    canvasId: project._id, status: 'completed', modelId: key.modelId,
    'inputSnapshot.generationFingerprint': key.fingerprint,
    outputKind: key.kind, outputUrl: { $type: 'string', $ne: '' },
  }, { projection: { _id: 1, createdAt: 1, outputUrl: 1 } }).sort({ createdAt: -1 }).limit(12).toArray();
  if (!await (await canvasProjectsCollection()).findOne(filter, { projection: { _id: 1 } })) return [];
  return jobs.map(job => ({ id: job._id.toHexString(), url: job.outputUrl!, kind: key.kind,
    createdAt: job.createdAt.toISOString(), current: node.data.outputUrl === job.outputUrl && !node.data.staleOutputUrl }));
}

export async function restoreGenerationMatch(canvasId: string, nodeId: string, jobId: string) {
  const context = await loadCanvas(canvasId);
  if (!context || typeof jobId !== 'string' || !ObjectId.isValid(jobId)) return null;
  const { filter, project, clerkUserId } = context;
  const job = await (await canvasJobsCollection()).findOne({ _id: new ObjectId(jobId), canvasId: project._id, status: 'completed' });
  const nodes = job && restoreGenerationNodes(project, nodeId, job);
  if (!nodes) return null;
  // Reject edits, new runs or membership changes between verification and commit.
  const saved = await updateCanvasWithHistory({ ...filter, nodes: project.nodes, edges: project.edges,
    updatedAt: project.updatedAt, activeFlowRun: project.activeFlowRun ?? { $exists: false },
    parallelFlowRuns: project.parallelFlowRuns ?? { $exists: false } }, {
    $set: { nodes, updatedAt: new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1)) },
    $unset: { agentUndo: '' },
  }, clerkUserId, 'restore');
  if (!saved) return null;
  await notifyGraphSaved(canvasId);
  return serializeCanvasProject(saved, clerkUserId);
}
