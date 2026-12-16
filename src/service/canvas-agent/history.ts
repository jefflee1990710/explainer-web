import { messageThreadFilter } from './thread-scope';
// Per-canvas chat history for the Scro canvas agent (`canvas_agent_messages`).

import { ObjectId, type ClientSession } from "mongodb";
import { canvasAgentMessagesCollection } from "@/dao";
import type { CanvasAgentMessage } from "@/model/canvas";
import { describeChange } from './change-summary';
import { proposalScope, type ProposalMessage } from './proposal';
import type { CanvasAgentMessageDto } from "@/model/canvas-agent";
import { readOwnedCanvas } from "@/service/canvas/use-cases/graph-edit";

type HistoryDeps = { canAccess: (userId: string, canvasId: string) => Promise<boolean>; messages: typeof canvasAgentMessagesCollection };
const historyDeps: HistoryDeps = { canAccess: async (userId, canvasId) => Boolean(await readOwnedCanvas(userId, canvasId)), messages: canvasAgentMessagesCollection };

export const CANVAS_AGENT_LIST_LIMIT = 100;

export function serializeCanvasAgentMessage(message: ProposalMessage): CanvasAgentMessageDto {
  const zh = message.language.startsWith('zh') || message.language === 'yue';
  const plan = message.proposal?.plan ?? message.plan;
  return {
    ...(message.proposal ? {proposal: {
      executionRequested: Boolean(message.proposal.executionRequest),
      groups: proposalScope(message.proposal).map(({ops,reorder}) => ({reorder, changes:ops.map(op=>describeChange(op,zh))})),
    }} : {}),
    id: message._id.toHexString(),
    ...(message.role === 'assistant' && message.activity ? { activity: message.activity } : {}),
    ...(message.pinnedAt ? { pinnedAt: message.pinnedAt.toISOString() } : {}),
    role: message.role,
    text: message.text,
    language: message.language,
    // Only present the storyboard, keeping internal prompts and memory server-side.
    ...(message.role === 'assistant' && plan && !message.undone ? { planPreview: {
      goal: plan.goal, durationSec: plan.durationSec, aspectRatio: plan.aspectRatio,
      scenes: plan.scenes.map(({ visualDescription, purpose, spokenLine, durationSec, onScreenText, transition }) =>
        ({ visualDescription, purpose, spokenLine, durationSec, onScreenText, transition })),
    } } : {}),
    ...(message.ops && message.ops.length > 0 ? { ops: message.ops } : {}),
    ...(message.question ? { question: message.question } : {}),
    ...(message.executionQuote ? {executionQuote:message.executionQuote} : {}),
    ...(message.executionConfirmedAt ? {executionConfirmed:true} : {}),
    ...(message.imageUrls && message.imageUrls.length > 0 ? { imageUrls: message.imageUrls } : {}),
    ...(message.documents?.length ? { documents: message.documents } : {}),
    ...(message.conflicts ? { conflicts: message.conflicts } : {}),
    ...(message.undone ? { undone: true } : {}),
    createdAt: message.createdAt.toISOString(),
  };
}

// Returns the newest `limit` messages in chronological order.
export async function listCanvasAgentMessages(
  clerkUserId: string,
  canvasId: string,
  limit = CANVAS_AGENT_LIST_LIMIT,
  deps: HistoryDeps = historyDeps,
  threadId?: string,
): Promise<CanvasAgentMessage[]> {
  if (!ObjectId.isValid(canvasId) || !await deps.canAccess(clerkUserId, canvasId)) return [];
  // Conversation ownership stays personal even on a shared graph.
  const collection = await deps.messages();
  const newest = await collection
    .find({ canvasId: new ObjectId(canvasId), clerkUserId, ...messageThreadFilter(threadId) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .toArray();
  return newest.reverse();
}

// Read independently so an updated plan cannot evict older defaults or revive an undone edit.
export async function readCreativeContext(clerkUserId: string, canvasId: ObjectId, messages = canvasAgentMessagesCollection, threadId?: string) {
  const collection = await messages();
  const latest = (field: 'memory' | 'plan') => collection.findOne(
    { canvasId, clerkUserId, ...messageThreadFilter(threadId), role: 'assistant', undone: { $ne: true }, [field]: { $exists: true } },
    { sort: { createdAt: -1, _id: -1 }, projection: { [field]: 1 } },
  );
  const [preferences, checkpoint] = await Promise.all([latest('memory'), latest('plan')]);
  return { memory: preferences?.memory, plan: checkpoint?.plan };
}

export async function appendCanvasAgentMessages(docs: CanvasAgentMessage[], session?:ClientSession): Promise<void> {
  if (docs.length === 0) return;
  const collection = await canvasAgentMessagesCollection();
  await collection.insertMany(docs,{session});
}

export async function clearCanvasAgentMessages(clerkUserId: string, canvasId: string, deps: HistoryDeps = historyDeps, threadId?: string): Promise<void> {
  if (!ObjectId.isValid(canvasId) || !await deps.canAccess(clerkUserId, canvasId)) return;
  const collection = await deps.messages();
  await collection.deleteMany({ canvasId: new ObjectId(canvasId), clerkUserId, ...messageThreadFilter(threadId) });
}
