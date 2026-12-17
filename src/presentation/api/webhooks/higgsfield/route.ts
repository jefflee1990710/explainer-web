import { NextResponse } from "next/server";
import { applyJobStatus } from "@/service/higgsfield/pipeline";
import { mediaUrlFromResponse } from "@/service/higgsfield/client";

type HiggsfieldPayload = {
  request_id?: string;
  requestId?: string;
  status?: string;
  images?: Array<{ url: string }>;
  video?: { url: string };
};

export async function POST(request: Request) {
  const secret = process.env.HF_WEBHOOK_SECRET;
  const params = new URL(request.url).searchParams;
  if (params.has('canvasJob')) {
    const { receiveCanvasWebhook } = await import('@/service/higgsfield/canvas-webhook');
    const { pollSingleCanvasJobById } = await import('@/service/canvas/execution/jobs/poll');
    const received = await receiveCanvasWebhook(params, secret, pollSingleCanvasJobById);
    return NextResponse.json({ received }, { status: received ? 200 : 401 });
  }
  const headerSecret =
    request.headers.get("x-higgsfield-secret") ||
    request.headers.get("x-webhook-secret");
  if (secret && headerSecret && headerSecret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as HiggsfieldPayload;
  const requestId = payload.request_id || payload.requestId;
  if (!requestId || !payload.status) {
    return NextResponse.json({ error: "Missing request" }, { status: 400 });
  }

  await applyJobStatus({
    requestId,
    status: payload.status,
    outputUrl: mediaUrlFromResponse({
      images: payload.images,
      video: payload.video,
    }),
  });

  return NextResponse.json({ received: true });
}
