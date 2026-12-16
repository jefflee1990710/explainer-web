import { DEFAULT_CANVAS_AGENT_THREAD_ID as DEFAULT } from '@/model/canvas-agent';
import type { CanvasProject } from '@/model/canvas';

// Never coerce a malformed selector into access to the default chat.
export function normalizedThreadId(id?: string) {
  if (id === undefined || id === DEFAULT) return undefined;
  if (typeof id !== 'string' || !/^[0-9a-f]{24}$/.test(id)) throw new Error('Invalid thread');
  return id;
}

export function messageThreadFilter(id?: string) {
  return { threadId: normalizedThreadId(id) ?? { $exists: false } };
}

// A shared canvas still has just one reversible graph edit.
export function threadUndoId(project: Pick<CanvasProject, 'agentUndo' | 'clerkUserId'>, userId: string, id?: string) {
  const undo = project.agentUndo;
  if (undo && (undo.userId ?? project.clerkUserId) === userId && undo.threadId === normalizedThreadId(id)) {
    return undo.messageId;
  }
}
