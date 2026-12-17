import { execFile } from 'node:child_process';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { parseMediaProbe } from '@/service/canvas/core/media-meta';
import { assertAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';

type Interval = { startSec: number; endSec: number };
export type InspectionMedia = { url: string; kind: 'image' | 'video'; interval?: Interval; continuity?: boolean };
export class InspectionRangeError extends Error {}
export type Sample = { jpeg: Buffer; seconds?: number };

// Enforce the byte limit on the decoded stream even without a Content-Length.
async function* download(media: InspectionMedia, request: typeof fetch, signal: AbortSignal, maxMiB: number) {
  assertAllowedCanvasMediaUrl(media.url);
  const max = maxMiB * 1024 * 1024;
  const response = await request(media.url, { signal, redirect: 'error', cache: 'no-store' });
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty media');
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > max) throw new Error('Unavailable');
    let length = 0;
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) return;
      length += chunk.value.byteLength;
      if (length > max) throw new Error('Oversized');
      yield chunk.value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

// Only local MP4/MOV or WebM inputs. Never let FFmpeg open a remote URL or playlist.
export async function sampleVideo(media: InspectionMedia, request: typeof fetch, signal: AbortSignal,
  review?: { timesSec?: number[]; count: number }) {
  const cwd = await mkdtemp(join(tmpdir(), 'canvas-inspect-'));
  try {
    const path = join(cwd, 'input');
    // Backpressure keeps large downloads off the JS heap, even for unseekable HTTP bodies.
    await writeFile(path, download(media, request, signal, review ? 128 : 32), { signal, flag: 'wx' });
    const file = await open(path);
    const bytes = Buffer.alloc(8);
    try { await file.read(bytes); } finally { await file.close(); }
    const format = bytes.subarray(4, 8).toString() === 'ftyp' ? 'mov'
      : bytes.subarray(0, 4).toString('hex') === '1a45dfa3' ? 'matroska' : undefined;
    if (!format) throw new Error('Unsupported container');
    const run = (args: string[], seek?: number) => promisify(execFile)(resolveFfmpegBinary(), [
      '-nostdin', '-hide_banner', '-threads', '1', '-max_pixels', '16777216',
      '-protocol_whitelist', 'file', '-f', format, ...(seek === undefined ? [] : ['-ss', String(seek)]), '-i', 'input', '-map', '0:V:0', '-an', '-sn', ...args,
    ], { cwd, signal, timeout: 6000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, encoding: 'buffer' });
    const probe = await run(['-t', '0', '-f', 'null', '-']);
    const { durationSec } = parseMediaProbe(probe.stderr.toString());
    if (!durationSec) throw new Error('Unsupported duration');
    const { startSec, endSec } = media.interval ?? { startSec: 0, endSec: durationSec };
    const requested = review?.timesSec;
    if (!(startSec >= 0 && endSec > startSec && endSec <= durationSec) ||
      (!requested && endSec - startSec > 120) || requested?.some(t => t < startSec || t >= endSec)) {
      throw new InspectionRangeError(`Video duration ${durationSec}s. Use times before the end or select startSec and endSec within this video, up to 120 seconds apart.`);
    }
    // Denser continuity checks retain the standard inspection byte and time limits.
    const count = review?.count ?? (media.continuity ? 9 : undefined);
    const fractions = count ? Array.from({ length: count }, (_, i) => i / (count - 1) * 0.95) : [0, 0.5, 0.9];
    const times = requested ?? fractions.map(f => startSec + (endSec - startSec) * f);
    const samples: Sample[] = [];
    for (const seconds of times) {
      // Seek before decoding and cap output so sparse tracks cannot cross the selection.
      const { stdout } = await run(['-t', String(endSec - seconds), '-frames:v', '1', '-vf',
        'scale=768:768:force_original_aspect_ratio=decrease', '-c:v', 'mjpeg', '-f', 'image2pipe', 'pipe:1'], seconds);
      if (stdout.length) samples.push({ jpeg: stdout, seconds });
      else if (requested) throw new InspectionRangeError(`No frame near ${seconds}s. Try an earlier timestamp.`);
    }
    if (!samples.length) throw new Error('No frames');
    return { samples, durationSec };
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

export async function inspectionSamples(media: InspectionMedia, request: typeof fetch, signal: AbortSignal): Promise<Sample[]> {
  if (media.kind === 'video') return (await sampleVideo(media, request, signal)).samples;
  const chunks: Uint8Array[] = [];
  for await (const chunk of download(media, request, signal, 8)) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  const image = sharp(bytes, { limitInputPixels: 32_000_000 });
  const { format } = await image.metadata();
  if (!['jpeg', 'png', 'webp', 'avif', 'heif', 'gif'].includes(format)) throw new Error('Unsupported image');
  const jpeg = await image.timeout({ seconds: 4 }).rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  return [{ jpeg }];
}
