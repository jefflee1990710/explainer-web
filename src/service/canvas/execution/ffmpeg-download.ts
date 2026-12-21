import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { assertAllowedCanvasMediaUrl } from './media-url-guard';

// Stage a seekable local file without exposing signed URLs to FFmpeg or following redirects.
export async function downloadCanvasMedia(url: string, dest: string): Promise<void> {
  assertAllowedCanvasMediaUrl(url);
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: 'error' });
  if (!response.ok || !response.body) {
    throw new Error(`無法下載輸入媒體（HTTP ${response.status}）`);
  }
  await pipeline(Readable.fromWeb(response.body as WebReadableStream), createWriteStream(dest));
}
