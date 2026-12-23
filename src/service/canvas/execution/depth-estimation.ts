import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { persistBuffer } from '@/service/higgsfield/persist';
import { assertAllowedCanvasMediaUrl } from './media-url-guard';
import { CANVAS_MAX_UPLOAD_BYTES } from '../core/media-upload-rules';

const maxBytes = 8 * 1024 * 1024;
const limitInputPixels = 32_000_000;
const queues = {
  depth: 'https://queue.fal.run/fal-ai/image-preprocessors',
  normals: 'https://queue.fal.run/microsoft/moge-2',
  legacyNormals: 'https://queue.fal.run/fal-ai/marigold-v2',
};
type Prediction = keyof typeof queues;
export type DepthRuntime = {
  key: string;
  nearWhite: boolean | null;
  request: typeof fetch;
  persist: typeof persistBuffer;
};

// Verified fal V2 output is full-frame inverse depth (near white); see pipeline-models.md.
export function depthRuntime(): DepthRuntime {
  return { key: process.env.FAL_KEY?.trim() ?? '', nearWhite: true, request: fetch, persist: persistBuffer };
}

export async function orientDepthSource(bytes: Buffer) {
  if (bytes.length > maxBytes) throw Error('Image too large');
  const image = sharp(bytes, { limitInputPixels });
  const meta = await image.metadata();
  if (!['jpeg', 'webp', 'png', 'heif'].includes(meta.format) || (meta.pages ?? 1) !== 1) throw Error('Invalid source');
  const { data: png, info } = await image.timeout({ seconds: 8 }).rotate().png().toBuffer({ resolveWithObject: true });
  // Hash the original bytes, not mutable node IDs or encoder-dependent re-exports.
  return { png, width: info.width, height: info.height, version: createHash('sha256').update(bytes).digest('hex') };
}

export async function normalizeDepth(png: Buffer, width: number, height: number, nearWhite: boolean): Promise<Buffer> {
  if (png.length > maxBytes || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height > limitInputPixels) throw Error('Invalid depth dimensions');
  const image = sharp(png, { limitInputPixels, ignoreIcc: true });
  const meta = await image.metadata();
  if (meta.format !== 'png' || (meta.pages ?? 1) !== 1 || (meta.orientation ?? 1) !== 1 ||
      meta.width * height !== meta.height * width) throw Error('Depth frame mismatch');
  // Inspect every original pixel before resizing. Never turn a colour visualization into depth.
  const rgba = await image.timeout({ seconds: 8 }).ensureAlpha().raw().toBuffer();
  const gray = Buffer.allocUnsafe(meta.width * meta.height);
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4, value = rgba[offset];
    if (value !== rgba[offset + 1] || value !== rgba[offset + 2] || rgba[offset + 3] !== 255) throw Error('Invalid depth colours');
    gray[i] = value;
  }
  // Downsampling can discard both extrema. Normalize only the surviving pixels.
  const pixels = meta.width > width
    ? await sharp(gray, { raw: { width: meta.width, height: meta.height, channels: 1 } })
        .resize(width, height, { fit: 'fill', kernel: 'nearest' }).greyscale().raw().toBuffer()
    : gray;
  let min = 255, max = 0;
  for (const value of pixels) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (min === max) throw Error('No depth variation');
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = Math.round(255 * (nearWhite ? pixels[i] - min : max - pixels[i]) / (max - min));
  }
  return sharp(pixels, { raw: { width: Math.min(width, meta.width), height: Math.min(height, meta.height), channels: 1 } })
    .resize(width, height, { fit: 'fill', kernel: 'nearest' }).toColourspace('b-w').png().toBuffer();
}

export class RetryDepth extends Error {}

// Stream-limit both media downloads, even if the server omits Content-Length.
async function download(url: string, runtime: DepthRuntime, kind?: 'snapshot' | 'normals') {
  const limit = kind === 'normals' ? 17 * 1024 * 1024 : kind === 'snapshot' ? CANVAS_MAX_UPLOAD_BYTES : maxBytes;
  const tooLarge = kind === 'snapshot' ? 'PNG snapshot exceeds 15 MiB' : 'Image too large';
  const response = await runtime.request(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const reader = response.body?.getReader();
  if (!reader) throw Error('Missing image');
  try {
    if (response.status >= 500 || response.status === 429) throw new RetryDepth();
    if (!response.ok) throw Error('Invalid image response');
    if (Number(response.headers.get('content-length')) > limit) throw Error(tooLarge);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return Buffer.concat(chunks);
      size += chunk.value.byteLength;
      if (size > limit) throw Error(tooLarge);
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function readCanvasImageBytes(url: string, runtime = depthRuntime(), kind?: 'snapshot') {
  assertAllowedCanvasMediaUrl(url);
  return download(url, runtime, kind);
}

export async function readDepthSource(url: string, runtime = depthRuntime()) {
  return orientDepthSource(await readCanvasImageBytes(url, runtime));
}

async function fal(prediction: Prediction, path: string, runtime: DepthRuntime, body?: string) {
  if (!runtime.key || (prediction === 'depth' && typeof runtime.nearWhite !== 'boolean')) throw Error('Image estimation unavailable');
  const response = await runtime.request(queues[prediction] + path, {
    method: body ? 'POST' : 'GET', body, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Key ${runtime.key}`, 'Content-Type': 'application/json' },
  });
  if (response.status >= 500 || response.status === 429) throw new RetryDepth();
  if (!response.ok) throw Error(`Image estimation ${body ? 'submit' : path.endsWith('/status') ? 'status' : 'result'} HTTP ${response.status}`);
  return response.json();
}

export async function submitEstimation(imageUrl: string, runtime: DepthRuntime, normalSize?: { width: number; height: number }): Promise<{ requestId: string }> {
  assertAllowedCanvasMediaUrl(imageUrl);
  const { request_id: requestId } = normalSize
    ? await fal('normals', '', runtime, JSON.stringify({ image_url: imageUrl, model: 'vitl-normal', resolution_level: 9, apply_mask: false, export_glb: false, export_ply: false }))
    : await fal('depth', '/depth-anything/v2', runtime, JSON.stringify({ image_url: imageUrl }));
  if (typeof requestId !== 'string' || !/^[\w-]+$/.test(requestId)) throw Error('Missing request ID');
  return { requestId };
}

export async function pollEstimation(requestId: string, runtime: DepthRuntime, prediction: Prediction, endpoint?: string): Promise<{ status: 'pending' } | { status: 'done'; url: string }> {
  if (!/^[\w-]+$/.test(requestId)) throw Error('Invalid request ID');
  // fal queue receipts are scoped to the application, not its subpath.
  if (prediction === 'normals' && endpoint !== 'microsoft/moge-2') prediction = 'legacyNormals';
  const path = `/requests/${requestId}`;
  const state = await fal(prediction, `${path}/status`, runtime);
  if (state.status === 'IN_QUEUE' || state.status === 'IN_PROGRESS') return { status: 'pending' };
  if (state.status !== 'COMPLETED' || state.error) throw Error('Image estimation request failed');
  const result = await fal(prediction, path, runtime);
  const image = prediction === 'normals' ? result.normal_map : result.image;
  if (typeof image?.url !== 'string') throw Error('Missing estimation image');
  return { status: 'done', url: image.url };
}

export async function readEstimationImage(url: string, runtime: DepthRuntime, prediction: Prediction) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !/(^|\.)fal\.media$/.test(target.hostname)) throw Error('Invalid fal output');
  return download(url, runtime, prediction === 'normals' ? 'normals' : undefined);
}
