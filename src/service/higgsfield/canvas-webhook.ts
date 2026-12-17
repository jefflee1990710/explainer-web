import { createHmac, timingSafeEqual } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getAppUrl, isPublicHttpUrl } from '@/util/app-url';

function signature(id: string, secret: string) {
  return createHmac('sha256', secret).update(`canvas:higgsfield:${id}`).digest('hex');
}

// The SDK forwards only the URL. Bind it to one job without exposing the shared key.
export function canvasWebhook(id: string, secret = process.env.HF_WEBHOOK_SECRET, base = getAppUrl()) {
  if (!secret || !ObjectId.isValid(id) || !isPublicHttpUrl(base) || !base.startsWith('https://')) return;
  const url = new URL('/api/webhooks/higgsfield', base);
  url.searchParams.set('canvasJob', id);
  const token = signature(id, secret);
  url.searchParams.set('signature', token);
  return { url: url.toString(), secret: token };
}

// Treat callbacks only as a wake-up signal. Status and media come from authenticated polling.
export async function receiveCanvasWebhook(params: URLSearchParams, secret: string | undefined,
  poll: (id: ObjectId) => Promise<unknown>) {
  const id = params.get('canvasJob');
  const token = params.get('signature');
  if (!secret || !id || !ObjectId.isValid(id) || !token || !/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(signature(id, secret)))) return false;
  await poll(new ObjectId(id));
  return true;
}
