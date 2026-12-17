import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { parseMediaProbe } from '@/service/canvas/core/media-meta';
import { assertAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';

export class AudioReviewError extends Error {}
const maxBytes = 32 * 1024 * 1024;

async function download(url: string, signal: AbortSignal) {
  assertAllowedCanvasMediaUrl(url);
  const response = await fetch(url, { signal, redirect: 'error', cache: 'no-store' });
  const reader = response.body?.getReader();
  if (!reader) throw new Error('No media');
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Unavailable');
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return Buffer.concat(chunks, length);
      length += chunk.value.byteLength;
      if (length > maxBytes) throw new Error('Oversized');
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function measurements(log: string, offset: number, endSec: number) {
  // loudnorm reports -inf for silence or an interval below its gating threshold.
  const metric = (key: string) => {
    const value = Number(log.match(new RegExp(`"${key}"\\s*:\\s*"([^"\\n]+)"`, 'g'))?.at(-1)?.split('"')[3]);
    return Number.isFinite(value) ? value : null;
  };
  const absolute = (seconds: number) => Math.min(endSec, Math.round((offset + seconds) * 1000) / 1000);
  const pauses = [];
  for (const [, end, duration] of log.matchAll(/\[silencedetect @ [^\]]+\] silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)) {
    pauses.push({ startSec: absolute(Math.max(0, Number(end) - Number(duration))), endSec: absolute(Number(end)) });
  }
  return {
    loudness: { integratedLufs: metric('input_i'), truePeakDbtp: metric('input_tp') },
    pauses: { thresholdDb: -40, minimumSec: 0.35, count: pauses.length, firstIntervals: pauses.slice(0, 30) },
  };
}

export async function reviewMedia(url: string, video: boolean, range: { startSec?: number; endSec?: number }, signal: AbortSignal) {
  const bytes = await download(url, signal);
  const cwd = await mkdtemp(join(tmpdir(), 'canvas-audio-review-'));
  try {
    await writeFile(join(cwd, 'input'), bytes, { signal });
    // Never allow playlists, network protocols or user-controlled paths in FFmpeg.
    const run = (args: string[], seek?: number) => promisify(execFile)(resolveFfmpegBinary(), [
      '-nostdin', '-hide_banner', '-nostats', '-threads', '1', '-max_pixels', '16777216',
      '-protocol_whitelist', 'file', '-format_whitelist', 'wav,mp3,aac,flac,ogg,mov,matroska,webm',
      ...(seek === undefined ? [] : ['-ss', String(seek)]), '-i', 'input', '-map', '0:a:0', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', ...args,
    ], { cwd, signal, timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024, encoding: 'buffer' });
    const probe = await run(['-t', '0', '-f', 'null', '-']);
    const { durationSec, hasVideo } = parseMediaProbe(probe.stderr.toString());
    if (!durationSec) throw new AudioReviewError('Cannot determine media duration.');
    const startSec = range.startSec ?? 0;
    const endSec = range.endSec ?? durationSec;
    if (endSec > durationSec || endSec - startSec > 120) {
      throw new AudioReviewError(`Duration ${durationSec}s. Select startSec and endSec within this file, up to 120s apart.`);
    }
    const duration = String(endSec - startSec);
    // Trim before measuring so the loudness filter cannot include audio past the selection.
    const { stderr } = await run(['-vn', '-af', `atrim=duration=${duration},silencedetect=n=-40dB:d=0.35,loudnorm=print_format=json`, '-t', duration, '-f', 'null', '-'], startSec);
    if (!stderr.includes('"input_i"')) throw new AudioReviewError('No measurable audio in this interval.');
    const evidence = measurements(stderr.toString(), startSec, endSec);
    const av = video && hasVideo;
    // Re-encode only the requested interval. Preserve shared timestamps for a coarse sync check.
    const preview = await run(['-t', duration, '-ac', '1', '-ar', '24000', '-b:a', '64k', ...(av ? [
      '-map', '0:V:0', '-vf', 'fps=6,scale=384:384:force_original_aspect_ratio=decrease:force_divisible_by=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-preset', 'veryfast', '-b:v', '300k', '-c:a', 'aac',
      '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4',
    ] : ['-vn', '-c:a', 'libmp3lame', '-f', 'mp3']), 'pipe:1'], startSec).catch(() => null);
    return { startSec, endSec, ...evidence, preview: preview?.stdout, mediaType: av ? 'video/mp4' : 'audio/mpeg' };
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}
