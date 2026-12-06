import { createHttpClient } from "@ably/pubsub-server";
import { canvasChangesChannel, CANVAS_SAVED_EVENT } from "@/service/canvas/core/realtime";

let publisher: ReturnType<typeof createHttpClient> | undefined;

// A notification failure must never turn an already committed save into a failed save.
export async function notifyGraphSaved(canvasId: string) {
  return notifyCanvasEvent(canvasId, CANVAS_SAVED_EVENT);
}

export async function notifyCanvasEvent(canvasId: string, event: string) {
  const key = process.env.ABLY_API_KEY;
  const namespace = process.env.CANVAS_REALTIME_NAMESPACE;
  if (process.env.CANVAS_REALTIME_ENABLED !== "1" || !key || !namespace) return;
  try {
    publisher ??= createHttpClient(key);
    await publisher.channels.get(canvasChangesChannel(namespace, canvasId)).publish(event, null);
  } catch {
    console.warn("Canvas graph saved, but realtime notification failed");
  }
}
