"use server";

import { APICallError, RetryError } from 'ai';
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

export async function confirmCanvasAgentExecutionAction(canvasId:string,messageId:string,quoteId:string): Promise<{ok:true;flowRunId:string}|{ok:false;error:string;quote?:import('@/model/canvas-agent').CanvasAgentExecutionQuote}> {
  const user = await requireAppUser();
  try {
    const {confirmCanvasAgentExecution} = await import('@/service/canvas-agent/execution-confirmation');
    return await confirmCanvasAgentExecution(user.clerkUserId,canvasId,messageId,quoteId);
  } catch (error) {
    return {ok:false as const,error:error instanceof Error ? error.message : 'Confirmation failed'};
  }
}

export async function listCanvasAgentMessagesAction(canvasId: string) {
  const user = await requireAppUser();
  return (await listCanvasAgentMessages(user.clerkUserId, canvasId)).map(
    serializeCanvasAgentMessage,
  );
}
export async function sendCanvasAgentMessageAction(
  input: SendCanvasAgentMessageInput,
): Promise<SendCanvasAgentMessageResult> {
  const user = await requireAppUser();
  try {
    return await sendCanvasAgentMessage(user.clerkUserId, input);
  } catch (error) {
    const cause = RetryError.isInstance(error) ? error.lastError : error;
    // Keep model inputs and attached user documents out of production logs.
    console.error('[canvas-agent] turn failed', APICallError.isInstance(cause)
      ? {statusCode: cause.statusCode, message: cause.message}
      : {message: cause instanceof Error ? cause.message : 'Unknown error'});
    return {
      ok: false,
      error: APICallError.isInstance(cause) && cause.statusCode === 503
        ? 'The assistant provider is temporarily unavailable. Please try again shortly.'
        : "The assistant could not answer. Please try again.",
    };
  }
}
export async function undoCanvasAgentTurnAction(
  canvasId: string,
  messageId: string,
) {
  const user = await requireAppUser();
  return undoCanvasAgentTurn(user.clerkUserId, canvasId, messageId);
}
export async function clearCanvasAgentMessagesAction(canvasId: string) {
  const user = await requireAppUser();
  await clearCanvasAgentMessages(user.clerkUserId, canvasId);
  return { ok: true };
}
