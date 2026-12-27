"use server";

import { APICallError, RetryError } from 'ai';
import { safeCanvasAgentMessage, serializeCanvasNodes, serializeCanvasQuote } from '@/presentation/serialize/canvas';
import { canvasIssueCode } from '@/service/canvas/core/execution-issue';
import { requireAppUser } from "@/service/auth";
import {
  clearCanvasAgentMessages,
  listCanvasAgentMessages,
  serializeCanvasAgentMessage,
} from "@/service/canvas-agent/history";
import {
  sendCanvasAgentMessage,
  undoCanvasAgentTurn,
  type SendCanvasAgentMessageInput,
} from "@/service/canvas-agent/turn-use-case";
export type { SendCanvasAgentMessageInput } from "@/service/canvas-agent/turn-use-case";
export type SendCanvasAgentMessageResult = Awaited<
  ReturnType<typeof sendCanvasAgentMessage>
>;

// Sign a dedicated PDF upload after checking the authenticated user.
export async function prepareCanvasAgentDocumentUploadAction(input: {
  fileName: string;
  size: number;
}) {
  const user = await requireAppUser();
  const { prepareCanvasAgentDocumentUpload } = await import("@/service/canvas-agent/chat-documents");
  return prepareCanvasAgentDocumentUpload(user.clerkUserId, input);
}

export async function confirmCanvasAgentExecutionAction(canvasId:string,messageId:string,quoteId:string,threadId?:string): Promise<{ok:true;flowRunId:string}|{ok:false;error:string;budgetIssue?:import('@/model/canvas-budget').CanvasBudgetIssue;quote?:import('@/model/canvas-agent').CanvasAgentExecutionQuote}> {
  const user = await requireAppUser();
  try {
    const {confirmCanvasAgentExecution} = await import('@/service/canvas-agent/execution-confirmation');
    const result = await confirmCanvasAgentExecution(user.clerkUserId,canvasId,messageId,quoteId,undefined,threadId);
    if (result.ok) return result;
    const quote = 'quote' in result ? result.quote : undefined;
    return { ok: false, error: canvasIssueCode({ lastError: result.error }),
      ...('budgetIssue' in result ? {budgetIssue:result.budgetIssue} : {}),
      ...(quote ? { quote: serializeCanvasQuote(quote) } : {}) };
  } catch {
    return { ok: false as const, error: 'SUBMISSION_UNKNOWN' };
  }
}

export async function listCanvasAgentMessagesAction(canvasId: string, threadId?: string) {
  const user = await requireAppUser();
  return (await listCanvasAgentMessages(user.clerkUserId, canvasId, undefined, undefined, threadId)).map(
    message => safeCanvasAgentMessage(serializeCanvasAgentMessage(message)),
  );
}
export async function sendCanvasAgentMessageAction(
  input: SendCanvasAgentMessageInput,
): Promise<SendCanvasAgentMessageResult> {
  const user = await requireAppUser();
  return sendTurn(user.clerkUserId, input);
}

// React Flight streams this Server Action result without a separate REST endpoint.
export async function streamCanvasAgentMessageAction(input: SendCanvasAgentMessageInput) {
  const user = await requireAppUser();
  const { createCanvasAgentReplyStream } = await import('@/service/canvas-agent/reply-stream');
  return createCanvasAgentReplyStream<SendCanvasAgentMessageResult>((onText, onProgress) =>
    sendTurn(user.clerkUserId, input, onText, onProgress));
}

async function sendTurn(userId: string, input: SendCanvasAgentMessageInput, onText?: (text: string) => void, onProgress?: (label: string) => void): Promise<SendCanvasAgentMessageResult> {
  try {
    const result = await sendCanvasAgentMessage(userId, input, onText, onProgress);
    if (!result.ok) return result;
    return { ...result, reply: safeCanvasAgentMessage(result.reply), graph: { ...result.graph, nodes: serializeCanvasNodes(result.graph.nodes) } };
  } catch (error) {
    const cause = RetryError.isInstance(error) ? error.lastError : error;
    // Keep model inputs and attached user documents out of production logs.
    console.error('[canvas-agent] turn failed', APICallError.isInstance(cause)
      ? {statusCode: cause.statusCode, message: cause.message}
      : {message: cause instanceof Error ? cause.message : 'Unknown error'});
    return {
      ok: false,
      error: APICallError.isInstance(cause) && [429, 500, 502, 503, 504].includes(cause.statusCode ?? 0)
        ? 'The assistant provider is temporarily unavailable. Please try again shortly.'
        : "The assistant could not answer. Please try again.",
    };
  }
}
export async function undoCanvasAgentTurnAction(
  canvasId: string,
  messageId: string,
  threadId?: string,
) {
  const user = await requireAppUser();
  const result = await undoCanvasAgentTurn(user.clerkUserId, canvasId, messageId, threadId);
  if (!result.ok) return result;
  return { ...result, graph: { ...result.graph, nodes: serializeCanvasNodes(result.graph.nodes) } };
}
export async function clearCanvasAgentMessagesAction(canvasId: string, threadId?: string) {
  const user = await requireAppUser();
  await clearCanvasAgentMessages(user.clerkUserId, canvasId, undefined, threadId);
  return { ok: true };
}
