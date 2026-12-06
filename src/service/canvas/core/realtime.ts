// This channel carries invalidations only; graph contents still require an authenticated read.
export const CANVAS_CHAT_EVENT = "conversation.message";
export const CANVAS_SAVED_EVENT = "graph.saved";
export function canvasChangesChannel(namespace: string, canvasId: string) {
  return `${namespace}:canvas:${canvasId}:changes`;
}
