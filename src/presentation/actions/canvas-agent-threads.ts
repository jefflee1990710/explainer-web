"use server";

import { safeCanvasAgentMessage } from '@/presentation/serialize/canvas';
import { requireAppUser } from '@/service/auth';
import { listPinnedCanvasAgentMessages, setCanvasAgentMessagePinned, createCanvasAgentThread, listCanvasAgentThreads, loadCanvasAgentThread, updateCanvasAgentThread } from '@/service/canvas-agent/threads';

export async function listCanvasAgentThreadsAction(canvasId: string, query?: string) {
  return listCanvasAgentThreads((await requireAppUser()).clerkUserId, canvasId, query);
}

export async function createCanvasAgentThreadAction(canvasId: string) {
  return createCanvasAgentThread((await requireAppUser()).clerkUserId, canvasId);
}

export async function loadCanvasAgentThreadAction(canvasId: string, threadId: string) {
  const page = await loadCanvasAgentThread((await requireAppUser()).clerkUserId, canvasId, threadId);
  return { ...page, messages: page.messages.map(safeCanvasAgentMessage) };
}

export async function renameCanvasAgentThreadAction(canvasId: string, threadId: string, title: string) {
  return updateCanvasAgentThread((await requireAppUser()).clerkUserId, canvasId, threadId, { title });
}

export async function setCanvasAgentThreadPinnedAction(canvasId: string, threadId: string, pinned: boolean) {
  return updateCanvasAgentThread((await requireAppUser()).clerkUserId, canvasId, threadId, { pinned });
}

export async function listPinnedCanvasAgentMessagesAction(canvasId: string, threadId: string) {
  return (await listPinnedCanvasAgentMessages((await requireAppUser()).clerkUserId, canvasId, threadId)).map(safeCanvasAgentMessage);
}

export async function setCanvasAgentMessagePinnedAction(canvasId: string, threadId: string, messageId: string, pinned: boolean) {
  return setCanvasAgentMessagePinned((await requireAppUser()).clerkUserId, canvasId, threadId, messageId, pinned);
}
