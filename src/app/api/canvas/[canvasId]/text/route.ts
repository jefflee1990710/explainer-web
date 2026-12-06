import { NextResponse } from "next/server";
import { getAuthSession } from "@/service/auth";
import { collaborativeFieldSchema, textUpdateRequestSchema } from "@/model/canvas-collaboration";
import { transactCanvasText } from "@/service/canvas/collaboration/text-store";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request, context: { params: Promise<{ canvasId: string }> }) {
  if (process.env.CANVAS_REALTIME_ENABLED !== "1") return NextResponse.json({ error: "disabled" }, { status: 503, headers });
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  const session = await getAuthSession();
  if (!session) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers });
  const { canvasId } = await context.params;
  try {
    const raw = await request.text();
    if (raw.length > 360_000) return NextResponse.json({ error: "too_large" }, { status: 413, headers });
    const body = JSON.parse(raw);
    const field = collaborativeFieldSchema.parse(body.field);
    if (typeof body.nodeId !== "string" || !body.nodeId.length || body.nodeId.length > 200) throw new Error("invalid_node");
    const update = body.update === undefined ? undefined : textUpdateRequestSchema.parse(body);
    const result = await transactCanvasText({ userId: session.uid, canvasId, nodeId: body.nodeId, field,
      update: update ? { generation: update.generation, bytes: Buffer.from(update.update, "base64") } : undefined });
    return NextResponse.json(result, { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "invalid_request";
    const status = code === "forbidden" ? 403 : code === "node_missing" ? 404
      : code === "node_busy" || code === "text_generation_changed" ? 409 : 400;
    return NextResponse.json({ error: ["forbidden", "node_missing", "node_busy", "text_generation_changed"].includes(code) ? code : "invalid_request" }, { status, headers });
  }
}
