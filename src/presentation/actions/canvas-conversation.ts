'use server';

import { getAuthSession } from '@/service/auth';
import { readOwnedCanvas } from '@/service/canvas/use-cases/graph-edit';
import { chatUnreadSnapshot, insertChatMessage, readChatPage } from '@/dao/canvas-conversation';
import { CANVAS_CHAT_LIMIT } from '@/model/canvas-conversation';
import { CANVAS_CHAT_EVENT } from '@/service/canvas/core/realtime';
import { notifyCanvasEvent } from '@/service/canvas/use-cases/notify-graph-saved';

// Never trust browser-supplied identity or a previous realtime subscription.
async function member(canvasId: string) {
  const session = await getAuthSession();
  if (!session || typeof canvasId !== 'string' || !await readOwnedCanvas(session.uid,canvasId)) throw new Error('Canvas access unavailable');
  return session;
}
export async function listCanvasChatAction(canvasId: string, before?: string) {
  const session = await member(canvasId);
  if (before !== undefined && (typeof before !== 'string' || !/^[a-f\d]{24}$/i.test(before))) throw new Error('Invalid cursor');
  return readChatPage(canvasId,session.uid,before);
}
export async function canvasChatUnreadAction(canvasId: string, after?: string) {
  const session = await member(canvasId);
  if (after !== undefined && (typeof after !== 'string' || !/^[a-f\d]{24}$/i.test(after))) throw new Error('Invalid cursor');
  return chatUnreadSnapshot(canvasId,session.uid,after);
}
export async function sendCanvasChatAction(canvasId: string, raw: string) {
  const session = await member(canvasId);
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > CANVAS_CHAT_LIMIT) throw new Error('Invalid message');
  const name = typeof session.name === 'string' && session.name.trim() ? session.name.trim().slice(0,80) : `Editor ${session.uid.slice(-4)}`;
  const avatarUrl = typeof session.picture === 'string' && session.picture.startsWith('https://') ? session.picture : undefined;
  await insertChatMessage(canvasId,session.uid,{name,avatarUrl},text);
  await notifyCanvasEvent(canvasId,CANVAS_CHAT_EVENT);
}
