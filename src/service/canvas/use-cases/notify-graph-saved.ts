import { createHttpClient } from "@ably/pubsub-server";
import { canvasChangesChannel, CANVAS_SAVED_EVENT } from "@/service/canvas/core/realtime";

let publisher: ReturnType<typeof createHttpClient> | undefined;

// A notification failure must never turn an already committed save into a failed save.
export async function notifyGraphSaved(canvasId: string) {
  return notifyCanvasEvent(canvasId, CANVAS_SAVED_EVENT);
}

// Concurrent node writes share a publish. Writes during the HTTP request need a new notice.
export function createJobNotifier(publish: (id: string) => Promise<void>) {
  const pending = new Map<string, Promise<void>>();
  return (id: string) => {
    const existing = pending.get(id);
    if (existing) return existing;
    const notice = new Promise<void>(resolve => setTimeout(resolve, 75)).then(() => {
      pending.delete(id);
      return publish(id);
    });
    pending.set(id, notice);
    return notice;
  };
}

const publishJobChange = createJobNotifier(notifyGraphSaved);

export async function notifyCanvasJobChanged(canvasId: string) {
  if (process.env.CANVAS_REALTIME_ENABLED !== '1' || !process.env.ABLY_API_KEY || !process.env.CANVAS_REALTIME_NAMESPACE) return;
  await publishJobChange(canvasId);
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
