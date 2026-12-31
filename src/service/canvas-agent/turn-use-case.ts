import { readPlanningBudget } from './planning-budget';
import { readAgentRevision } from '@/service/canvas/history/restore';
import { verificationFailures, type ChangeReviewContext } from './change-review';
import { requireAgentThread } from './threads';
import { messageThreadFilter, normalizedThreadId, threadUndoId } from './thread-scope';
import { turnKey, withTurnControl, type TurnControl } from './turn-control';
import { makeProposal, type ProposalMessage } from './proposal';
import { resolveProposal } from './resolve-proposal';
import { quoteCanvasAgentExecution } from './execution-confirmation';
import { canvasAgentMessagesCollection } from "@/dao";
import { getClientPromise } from "@/dao/mongo";
import { ObjectId } from "mongodb";
import type { CanvasAgentMessage } from "@/model/canvas";
import {
  isCanvasAgentLanguage,
  type CanvasAgentLanguage,
} from "@/model/canvas-agent";
import { getCanvasModelCatalog } from "@/service/canvas/catalog/model-catalog";
import { listCanvasLibraryAssets } from "@/service/canvas/use-cases/projects";
import { fillMissingMediaMeta } from "@/service/canvas/use-cases/media-meta";
import {
  commitGraphEdit,
  readOwnedCanvas,
} from "@/service/canvas/use-cases/graph-edit";
import { canvasGroupsForProject } from "@/service/canvas/core/groups";
import { IncompleteCanvasEdit, matchesCommittedEdit, retryEdit } from './commit-check';
import { assertNoNewDirectors } from './director-policy';
import { graphDelta } from "./reconcile";
import {
  readCreativeContext,
  appendCanvasAgentMessages,
  listCanvasAgentMessages,
  serializeCanvasAgentMessage,
} from "./history";
import {
  filterCanvasAgentImageUrls,
  parseCanvasAgentImageUrls,
} from "./chat-images";
import { CANVAS_AGENT_HISTORY_LIMIT, runCanvasAgentTurn } from "./loop";
import { parseCanvasAgentDocuments } from "./chat-documents";
import { CANVAS_AGENT_MESSAGE_MAX } from "./context-block";

// Consume the receipt and mark its history entry in the same transaction.
export async function undoCanvasAgentTurn(
  userId: string,
  canvasId: string,
  messageId: string,
  threadId?: string,
) {
  if (!ObjectId.isValid(canvasId) || !ObjectId.isValid(messageId))
    return { ok: false as const };
  const client = await getClientPromise();
  const messages = await canvasAgentMessagesCollection();
  return client.withSession((session) =>
    session.withTransaction(async () => {
      const identity = {
        _id: new ObjectId(messageId), canvasId: new ObjectId(canvasId), clerkUserId: userId,
        role: 'assistant' as const, ...messageThreadFilter(threadId),
      };
      if (!await messages.findOne(identity, { session, projection: { _id: 1 } })) return { ok: false as const };
      const result = await commitGraphEdit(
        userId,
        canvasId,
        { undoId: messageId, threadId: normalizedThreadId(threadId) },
        session,
      );
      if (!result?.applied) return { ok: false as const };
      await messages.updateOne(
        identity,
        { $set: { undone: true } },
        { session },
      );
      return {
        ok: true as const,
        graph: {
          nodes: result.project.nodes,
          edges: result.project.edges,
          groups: result.project.groups ?? [],
        },
      };
    }),
  );
}

export type SendCanvasAgentMessageInput = {
  threadId?: string;
  canvasId: string;
  text: string;
  language: CanvasAgentLanguage;
  review?: 'quality' | 'continuity';
  turnId?: string;
  decision?: {messageId:string; selected:number[] | null};
  imageUrls?: string[];
  documents?: { url: string; name: string }[];
};
export async function sendCanvasAgentMessage(
  userId: string,
  input: SendCanvasAgentMessageInput,
  onText?: (text: string) => void,
  onProgress?: (label: string) => void,
) {
  if (('askOnly' in input && input.askOnly) || ('planFirst' in input && input.planFirst))
    return { ok: false as const, error: 'Assistant updated. Refresh before sending.' };
  if (input.review && input.decision !== undefined) return { ok: false as const, error: 'Video review is read-only' };
  const run = (control?: TurnControl) => processTurn(userId, input, onText, onProgress, control);
  if (input.turnId === undefined) return run();
  const key = turnKey(userId, input.canvasId, input.turnId);
  if (!key) return { ok: false as const, error: 'Invalid turn' };
  return withTurnControl(key, run);
}

async function processTurn(
  userId: string,
  input: SendCanvasAgentMessageInput,
  onText?: (text: string) => void,
  onProgress?: (label: string) => void,
  control?: TurnControl,
) {
  if (input.decision !== undefined) return resolveProposal(userId, input.canvasId, input.decision, undefined, control, input.threadId);
  const startedAt = Date.now();
  const labels: string[] = [];
  const text = input.text.trim();
  const images = parseCanvasAgentImageUrls(input.imageUrls, userId);
  if (!images.ok) return images;
  const documents = parseCanvasAgentDocuments(input.documents, userId, images.urls.length);
  if (!documents.ok) return documents;
  if (
    (!text && !images.urls.length && !documents.documents.length) ||
    text.length > CANVAS_AGENT_MESSAGE_MAX ||
    !isCanvasAgentLanguage(input.language)
  )
    return { ok: false as const, error: "Invalid message" };
  const project = await readOwnedCanvas(userId, input.canvasId);
  if (!project) return { ok: false as const, error: "Canvas not found" };
  const threadId = await requireAgentThread(userId, project._id, input.threadId);
  const [budget, catalog, library, history, nodes, creative] = await Promise.all([
    readPlanningBudget(project), getCanvasModelCatalog(),
    listCanvasLibraryAssets(userId),
    listCanvasAgentMessages(userId, input.canvasId, CANVAS_AGENT_HISTORY_LIMIT, undefined, threadId),
    input.review ? project.nodes : fillMissingMediaMeta(userId, input.canvasId, project.nodes,
      // Avoid writes outside the cancellation-guarded transaction.
      control ? { saveMeta: async () => {} } : undefined),
    readCreativeContext(userId, project._id, undefined, threadId),
  ]);
  const base = {
    nodes,
    edges: project.edges,
    groups: canvasGroupsForProject(nodes, project.groups),
  };
  const currentVersion = (project as typeof project & {historyVersion?:number}).historyVersion ?? 1;
  const changeReview: ChangeReviewContext = {
    currentVersion, checks: [],
    read: version => readAgentRevision(userId, input.canvasId, currentVersion, version),
  };
  const turn = await runCanvasAgentTurn({
    budget, changeReview,
    ...base,
    ...creative,
    review: input.review,
    signal: control?.signal,
    // Store tool names only, never arguments or intermediate outputs.
    onProgress: label => {
      labels.push(label);
      onProgress?.(label);
    },
    language: input.language,
    message: text,
    imageUrls: images.urls,
    documents: documents.documents,
    documentUserId: userId,
    onText,
    catalog,
    history: history.map((m: ProposalMessage) => ({
      role: m.role,
      text: m.proposal ? `[Pending proposal; no changes applied] ${m.text}` : m.question
        ? `${m.text}\n[Asked the user: ${m.question.question} Options: ${m.question.options.map((o) => o.label).join(" / ")}]`
        : m.text,
      imageUrls: filterCanvasAgentImageUrls(m.imageUrls, userId),
      documents: (() => {
        const parsed = parseCanvasAgentDocuments(m.documents, userId);
        return parsed.ok ? parsed.documents : [];
      })(),
    })),
    assets: [
      ...library.characters,
      ...library.outfits,
      ...library.products,
      ...library.recentOutputs,
    ],
    characters: library.characterOptions,
  });
  assertNoNewDirectors(base.nodes, turn.nodes);
  if (turn.ops.length && verificationFailures(turn, changeReview.checks).length) {
    return {ok:false as const,error:retryEdit[input.language]};
  }
  const common = {
    ...(threadId ? { threadId } : {}),
    canvasId: project._id,
    clerkUserId: userId,
    language: input.language,
  };
  const now = Date.now();
  const user: CanvasAgentMessage = {
    ...common,
    _id: new ObjectId(),
    role: "user",
    createdAt: new Date(now),
    text,
    ...(images.urls.length ? { imageUrls: images.urls } : {}),
    ...(documents.documents.length ? { documents: documents.documents } : {}),
  };
  const reply: ProposalMessage = {
    ...common,
    _id: new ObjectId(),
    role: "assistant",
    createdAt: new Date(now + 1),
    text: turn.reply,
    activity: { labels, startedAt, finishedAt: now },
    ...(turn.memory ? { memory: turn.memory } : {}),
    ...(turn.plan !== undefined ? { plan: turn.plan } : {}),
    ...(turn.ops.length ? { ops: turn.ops } : {}),
    ...(turn.question ? { question: turn.question } : {}),
  };
  if (turn.requiresReview && turn.ops.length) {
    const proposal = makeProposal(base, turn);
    if (proposal.groups.length) {
      reply.proposal = {...proposal, userMessageId:user._id,
        ...(changeReview.checks.length ? {checks:changeReview.checks} : {}),
        ...(turn.memory ? {memory:turn.memory} : {}),
        ...(turn.plan !== undefined ? {plan:turn.plan} : {}),
        ...(turn.executionRequest ? {executionRequest:turn.executionRequest} : {})};
      delete reply.ops;
      delete reply.memory;
      delete reply.plan;
      if (turn.executionRequest) reply.text = input.language.startsWith('zh') || input.language==='yue'
        ? '請先核准修改，再確認生成報價。' : 'Review edits before confirming a generation quote.';
      const current = await readOwnedCanvas(userId,input.canvasId);
      if (!current) return {ok:false as const,error:'Canvas not found'};
      await (await getClientPromise()).withSession(session=>session.withTransaction(async () => {
        await control?.commit(session);
        await appendCanvasAgentMessages([user,reply],session);
      }));
      return {ok:true as const,user:serializeCanvasAgentMessage(user),reply:serializeCanvasAgentMessage(reply),
        appliedNodeIds:[] as string[],ops:[],conflicts:0,undoId:threadUndoId(current, userId, threadId),fitViewNodeIds:undefined,
        graph:{nodes:current.nodes,edges:current.edges,groups:canvasGroupsForProject(current.nodes,current.groups)}};
    }
    // A draft whose operations cancel out must not be presented as a saved proposal.
    return {ok:false as const,error:retryEdit[input.language]};
  }
  // The graph and its inverse share one CAS; never save the model's stale full snapshot.
  const client = await getClientPromise();
  const delta = graphDelta(base, turn);
  const result = await client.withSession((session) =>
    session.withTransaction(async () => {
      await control?.commit(session);
      const committed = turn.ops.length
        ? await commitGraphEdit(
            userId,
            input.canvasId,
            { delta, turnId: reply._id.toHexString(), threadId },
            session,
          )
        : null;
      if (turn.ops.length && !committed) throw new Error("Canvas not found");
      // Never persist a partial scene, a misleading success message or an invalid checkpoint.
      if (committed && (!committed.applied || committed.conflicts ||
          committed.project.agentUndo?.messageId !== reply._id.toHexString() ||
          !matchesCommittedEdit(committed.project, delta) || verificationFailures(committed.project, changeReview.checks).length)) {
        throw new IncompleteCanvasEdit();
      }
      reply.conflicts = committed?.conflicts ?? 0;
      await appendCanvasAgentMessages([user, reply], session);
      return committed;
    }),
  ).catch(error => {
    if (error instanceof IncompleteCanvasEdit) return error;
    throw error;
  });
  if (result instanceof IncompleteCanvasEdit) return { ok: false as const, error: retryEdit[input.language] };
  const current =
    result?.project ?? (await readOwnedCanvas(userId, input.canvasId));
  if (!current) return { ok: false as const, error: "Canvas not found" };
  // Quote only the committed graph, never the model's stale working copy.
  if (turn.executionRequest) {
    reply.executionQuote = await quoteCanvasAgentExecution(userId, input.canvasId, turn.executionRequest);
    await (await canvasAgentMessagesCollection()).updateOne({_id:reply._id,canvasId:project._id,clerkUserId:userId,...messageThreadFilter(threadId)},{$set:{executionQuote:reply.executionQuote}});
  }
  return {
    fitViewNodeIds: turn.fitViewNodeIds,
    ok: true as const,
    user: serializeCanvasAgentMessage(user),
    reply: serializeCanvasAgentMessage(reply),
    appliedNodeIds:
      current.agentUndo?.messageId === reply._id.toHexString()
        ? current.agentUndo.delta.nodes.map((change) => change.id)
        : [],
    ops: turn.ops,
    conflicts: result?.conflicts ?? 0,
    undoId: threadUndoId(current, userId, threadId),
    graph: {
      nodes: current.nodes,
      edges: current.edges,
      groups: canvasGroupsForProject(current.nodes, current.groups),
    },
  };
}
