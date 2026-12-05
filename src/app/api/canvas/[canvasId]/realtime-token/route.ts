import { NextResponse } from "next/server";
import { Rest } from "ably";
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
  // Presence only until durable collaboration and revocation gates are enabled.
  const channel = `${namespace}:canvas:${canvasId}:presence`;
  const ably = new Rest(key);
  const token = await ably.auth.createTokenRequest({
    clientId: session.uid,
    ttl: 60_000,
    capability: JSON.stringify({ [channel]: ["presence", "subscribe"] }),
  });
  return NextResponse.json({ token, channel, userId: session.uid }, { headers });
}
