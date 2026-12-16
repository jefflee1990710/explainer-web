import { ObjectId } from 'mongodb';
import { canvasAgentMessagesCollection, canvasAgentThreadsCollection, canvasProjectsCollection } from '@/dao';
import { DEFAULT_CANVAS_AGENT_THREAD_ID as DEFAULT, type CanvasAgentThreadDto } from '@/model/canvas-agent';
import type { CanvasAgentThread } from '@/model/canvas';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { serializeCanvasAgentMessage } from './history';
import { messageThreadFilter, normalizedThreadId, threadUndoId } from './thread-scope';
import { readAgentPage } from '@/service/canvas/use-cases/workspace';

export const threadDeps = {
  threads: canvasAgentThreadsCollection,
  messages: canvasAgentMessagesCollection,
  projects: canvasProjectsCollection,
};

async function member(clerkUserId: string, id: string, deps: typeof threadDeps) {
  if (typeof id !== 'string' || !ObjectId.isValid(id)) throw new Error('Invalid canvas');
  const canvasId = new ObjectId(id);
  const project = await (await deps.projects()).findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) },
    { projection: { clerkUserId: 1, 'agentUndo.messageId': 1, 'agentUndo.userId': 1, 'agentUndo.threadId': 1 } });
  if (!project) throw new Error('Canvas unavailable');
  return { scope: { clerkUserId, canvasId }, project };
}

// Sending is the only path that can insert messages. Never allow invented thread IDs.
export async function requireAgentThread(clerkUserId: string, canvasId: ObjectId, id?: string, deps = threadDeps) {
  const threadId = normalizedThreadId(id);
  if (threadId && !await (await deps.threads()).findOne({ clerkUserId, canvasId, threadId }, { projection: { _id: 1 } })) {
    throw new Error('Thread unavailable');
  }
  return threadId;
}

export async function loadCanvasAgentThread(user: string, id: string, threadId: string, deps = threadDeps) {
  const { scope, project } = await member(user, id, deps);
  if (typeof threadId !== 'string') throw new Error('Invalid thread');
  await requireAgentThread(user, scope.canvasId, threadId, deps);
  const page = await readAgentPage(user, scope.canvasId, undefined, deps.messages, threadId);
  return { ...page, undoId: threadUndoId(project, user, threadId) };
}

type Summary = { _id: string; first: string; last: string; updatedAt: Date; hit?: [Date, string] | null };
function describe(thread: Pick<CanvasAgentThread, 'threadId' | 'title' | 'pinned' | 'createdAt'>, summary?: Summary, query = ''): CanvasAgentThreadDto {
  const text = summary?.hit?.[1] ?? summary?.last ?? '';
  const start = Math.max(0, text.toLowerCase().indexOf(query) - 40);
  return {
    id: thread.threadId,
    title: thread.title || summary?.first.trim().replace(/\s+/g, ' ').slice(0, 80) || 'New chat',
    updatedAt: (summary?.updatedAt ?? thread.createdAt).toISOString(),
    pinned: thread.pinned,
    preview: text.slice(start, start + Math.max(180, query.length + 80)),
  };
}

export async function listCanvasAgentThreads(user: string, id: string, search = '', deps = threadDeps) {
  if (typeof search !== 'string' || search.length > 200 || search.includes('\0')) throw new Error('Invalid query');
  const query = search.trim().toLowerCase();
  const { scope, project } = await member(user, id, deps);
  const [threads, messages] = await Promise.all([deps.threads(), deps.messages()]);
  // Group all messages in MongoDB. Match literal text beyond the newest page without exposing private plans.
  const regex = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const [rows, summaries] = await Promise.all([
    threads.find(scope).toArray(),
    messages.aggregate<Summary>([
      { $match: scope },
      { $sort: { threadId: 1, createdAt: -1, _id: -1 } },
      { $group: {
        _id: { $ifNull: ['$threadId', DEFAULT] }, first: { $last: '$text' }, last: { $first: '$text' }, updatedAt: { $first: '$createdAt' },
        ...(query ? { hit: { $max: { $cond: [
          { $regexMatch: { input: '$text', regex: { $literal: regex }, options: 'i' } }, ['$createdAt', '$text'], null,
        ] } } } : {}),
      } },
    ]).toArray(),
  ]);
  const byId = new Map(summaries.map(row => [row._id, row]));
  if (!rows.some(row => row.threadId === DEFAULT)) {
    rows.push({ ...scope, _id: project._id, threadId: DEFAULT, pinned: false, createdAt: project._id.getTimestamp() });
  }
  return rows.flatMap(row => {
    const summary = byId.get(row.threadId);
    const dto = describe(row, summary, query);
    return !query || summary?.hit || dto.title.toLowerCase().includes(query) ? [dto] : [];
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
}

export async function createCanvasAgentThread(user: string, id: string, deps = threadDeps) {
  const { scope } = await member(user, id, deps);
  const _id = new ObjectId();
  const thread = { ...scope, _id, threadId: _id.toHexString(), createdAt: new Date(), pinned: false };
  await (await deps.threads()).insertOne(thread);
  return describe(thread);
}

export async function updateCanvasAgentThread(user: string, id: string, threadId: string, change: { title: string } | { pinned: boolean }, deps = threadDeps) {
  if (typeof threadId !== 'string') throw new Error('Invalid thread');
  const legacy = !normalizedThreadId(threadId);
  let patch: { title: string } | { pinned: boolean };
  if ('title' in change) {
    if (typeof change.title !== 'string' || !change.title.trim() || change.title.length > 100) throw new Error('Invalid title');
    patch = { title: change.title.trim() };
  } else {
    if (typeof change.pinned !== 'boolean') throw new Error('Invalid pin');
    patch = { pinned: change.pinned };
  }
  const { scope } = await member(user, id, deps);
  const result = await (await deps.threads()).updateOne({ ...scope, threadId }, {
    $set: patch,
    $setOnInsert: { createdAt: scope.canvasId.getTimestamp(), ...('title' in patch ? { pinned: false } : {}) },
  }, { upsert: legacy });
  if (!result.matchedCount && !result.upsertedCount) throw new Error('Thread unavailable');
  return { ok: true as const };
}

// Messages are personal already. Keeping the pin on the row makes clearing atomic with deletion.
export async function listPinnedCanvasAgentMessages(user: string, id: string, threadId: string, deps = threadDeps) {
  if (typeof threadId !== 'string') throw new Error('Invalid thread');
  const { scope } = await member(user, id, deps);
  const rows = await (await deps.messages()).find({
    ...scope, ...messageThreadFilter(threadId), pinnedAt: { $exists: true },
  }, { projection: { memory: 0 } }).sort({ pinnedAt: -1, _id: -1 }).toArray();
  return rows.map(serializeCanvasAgentMessage);
}

export async function setCanvasAgentMessagePinned(user: string, id: string, threadId: string, messageId: string, pinned: boolean, deps = threadDeps) {
  if (typeof threadId !== 'string' || typeof messageId !== 'string' || !ObjectId.isValid(messageId) || typeof pinned !== 'boolean') {
    throw new Error('Invalid pin');
  }
  const { scope } = await member(user, id, deps);
  const pinnedAt = new Date();
  const result = await (await deps.messages()).updateOne({
    ...scope, ...messageThreadFilter(threadId), _id: new ObjectId(messageId),
  }, pinned ? { $set: { pinnedAt } } : { $unset: { pinnedAt: '' } });
  if (!result.matchedCount) throw new Error('Message unavailable');
  return { pinnedAt: pinned ? pinnedAt.toISOString() : null };
}
