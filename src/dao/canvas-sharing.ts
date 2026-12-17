import { ObjectId, type ClientSession, type Collection } from "mongodb";
import { getClientPromise, getDb } from "@/dao/mongo";
import type { CanvasProject } from "@/model/canvas";
import { flowPath, flowWriteIds, runningFlows } from '@/service/canvas/core/active-flows';
import type { CanvasInvitation } from "@/model/canvas-sharing";
import type { SharingRepository, SharingTransaction } from "@/service/canvas/sharing/repository";

type SharingProject = CanvasProject & { sharingRevision?: number };
type InviteQuota = { _id: string; count: number; expiresAt: Date };
let indexes: Promise<void> | undefined;

export async function canvasInvitationsCollection(): Promise<Collection<CanvasInvitation>> {
  const db = await getDb();
  const collection = db.collection<CanvasInvitation>("canvas_invitations");
  indexes ??= Promise.all([
    collection.createIndex({ canvasId: 1, createdAt: -1 }),
    collection.createIndex({ email: 1, status: 1, expiresAt: 1 }),
    collection.createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection<InviteQuota>("canvas_invite_quotas").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).then(() => {}).catch((error) => { indexes = undefined; throw error; });
  await indexes;
  return collection;
}

// Keep shared waiting nodes intact if another live flow still depends on them.
export function editorFlowRevocations(
  project: Pick<CanvasProject, 'clerkUserId' | 'activeFlowRun' | 'parallelFlowRuns'>,
  editorUserIds: string[],
) {
  const allowed = new Set([project.clerkUserId, ...editorUserIds]);
  const paths: string[] = [];
  const revoked = new Set<string>();
  const retained = new Set<string>();
  for (const run of runningFlows(project)) {
    const stop = !allowed.has(run.runnerUserId ?? project.clerkUserId);
    if (stop) paths.push(flowPath(run.flowRunId));
    const nodes = stop ? revoked : retained;
    for (const id of flowWriteIds(run)) nodes.add(id);
  }
  return { paths, waitingIds: [...revoked].filter(id => !retained.has(id)) };
}

async function context(canvasId: string, session?: ClientSession): Promise<SharingTransaction> {
  const db = await getDb();
  const projects = db.collection<SharingProject>("canvas_projects");
  const invitations = await canvasInvitationsCollection();
  const quotas = db.collection<InviteQuota>("canvas_invite_quotas");
  const _id = new ObjectId(canvasId);
  const options = { session };
  return {
    getProject: () => projects.findOne({ _id }, options),
    async saveEditors(editorUserIds) {
      const project = await projects.findOne({ _id }, {
        ...options, projection: { clerkUserId: 1, activeFlowRun: 1, parallelFlowRuns: 1 },
      });
      if (!project) throw new Error('Canvas no longer exists');
      const { paths, waitingIds } = editorFlowRevocations(project, editorUserIds);
      const now = new Date();
      const changes: Record<string, string | boolean | Date> = {};
      for (const path of paths) {
        changes[`${path}.status`] = 'stopped';
        changes[`${path}.aborted`] = true;
        changes[`${path}.updatedAt`] = now;
      }
      // Membership and flow stops commit together. Already submitted jobs still settle.
      const result = await projects.updateOne({ _id }, { $set: {
        editorUserIds, ...changes, ...(paths.length ? { updatedAt: now } : {}),
        ...(waitingIds.length ? { 'nodes.$[waiting].data.status': 'idle' } : {}),
      } }, { ...options, ...(waitingIds.length ? { arrayFilters: [{
        'waiting.id': { $in: waitingIds }, 'waiting.data.status': 'queued', 'waiting.data.lastJobId': { $exists: false },
      }] } : {}) });
      if (!result.matchedCount) throw new Error('Canvas no longer exists');
    },
    listInvitations: () => invitations.find({ canvasId: _id }, options).toArray(),
    async saveInvitation(invitation) {
      if (!invitation.canvasId.equals(_id)) throw new Error("Invitation canvas mismatch");
      await invitations.replaceOne({ _id: invitation._id, canvasId: _id }, invitation, { ...options, upsert: true });
    },
    async takeInviteQuota(userId, now) {
      // A per-owner, fixed UTC hour counter also bounds abuse across different canvases.
      const hour = Math.floor(now.getTime() / 3600_000);
      const quota = await quotas.findOneAndUpdate({ _id: `${userId}:${hour}` }, {
        $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 2) * 3600_000) },
      }, { ...options, upsert: true, returnDocument: "after" });
      return Boolean(quota && quota.count <= 20);
    },
  };
}

export const mongoSharingRepository: SharingRepository = {
  async read(canvasId, work) { return work(await context(canvasId)); },
  async transaction(canvasId, work) {
    // Existing canvas-agent code already requires replica-set transactions. Fail closed on standalone Mongo.
    const client = await getClientPromise();
    const db = await getDb();
    await canvasInvitationsCollection(); // Build indexes outside transaction callbacks.
    return client.withSession((session) => session.withTransaction(async () => {
      // A real project write serializes accept/revoke/remove and conflicts with concurrent deletion.
      await db.collection<SharingProject>("canvas_projects").updateOne(
        { _id: new ObjectId(canvasId) }, { $inc: { sharingRevision: 1 } }, { session },
      );
      return work(await context(canvasId, session));
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, maxCommitTimeMS: 10_000 }));
  },
  async findInvitation(id) { return (await canvasInvitationsCollection()).findOne({ _id: new ObjectId(id) }); },
  async pendingForEmail(email, now) {
    return (await canvasInvitationsCollection()).find({ email, status: "pending", expiresAt: { $gt: now } }).sort({ createdAt: -1 }).limit(100).toArray();
  },
};
