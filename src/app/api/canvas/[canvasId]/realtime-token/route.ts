import { NextResponse } from "next/server";
import { createHttpClient } from "@ably/pubsub-server";
import { canvasChangesChannel } from "@/service/canvas/core/realtime";
import { getAuthSession } from "@/service/auth";
import { readOwnedCanvas } from "@/service/canvas/use-cases/graph-edit";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ canvasId: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  if (process.env.CANVAS_REALTIME_ENABLED !== "1") return NextResponse.json({ error: "realtime_unavailable" }, { status: 503, headers });
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  const session = await getAuthSession();
  if (!session) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers });
  const { canvasId } = await context.params;
  const project = await readOwnedCanvas(session.uid, canvasId);
  if (!project) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  const key = process.env.ABLY_API_KEY;
  const namespace = process.env.CANVAS_REALTIME_NAMESPACE;
  if (!key || !namespace) return NextResponse.json({ error: "realtime_unavailable" }, { status: 503, headers });
  // Browsers can receive save notices, but only the server can publish them.
  const changesChannel = canvasChangesChannel(namespace, canvasId);
  const channel = `${namespace}:canvas:${canvasId}:presence`;
  const ably = createHttpClient(key);
  const token = await ably.auth.createTokenRequest({
    clientId: session.uid,
    ttl: 60_000,
    capability: JSON.stringify({ [channel]: ["presence", "subscribe"], [changesChannel]: ["subscribe"] }),
  });
  return NextResponse.json({ token, channel, changesChannel, userId: session.uid,
    name: typeof session.name === "string" ? session.name.slice(0, 80) : undefined,
    avatarUrl: typeof session.picture === "string" && session.picture.startsWith("https://") && session.picture.length <= 2048 ? session.picture : undefined,
  }, { headers });
}
