import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { assertAllowedCanvasMediaUrl } from '../media-url-guard';

// Distribute cues over active 20 ms windows, not over pauses. This is not ASR.
export function envelopeStarts(levels: number[], count: number) {
  const floor = Math.max(.003, Math.max(...levels) * .08);
  const active = levels.flatMap((level, i) => level >= floor ? [i] : []);
  if (active.length < count) return;
  return Array.from({ length: count }, (_, i) => active[Math.floor(i * active.length / count)] / 50);
}

export async function audioStarts(url: string, duration: number, count: number) {
  assertAllowedCanvasMediaUrl(url);
  const signal = AbortSignal.timeout(25000), limit = 32 * 1024 * 1024;
  const response = await fetch(url, { signal, redirect: 'error', cache: 'no-store' });
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > limit) return;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) return;
      chunks.push(chunk.value);
    }
  } finally { await reader.cancel().catch(() => undefined); }

  // FFmpeg receives only a seekable staged file, never the signed media URL.
  const cwd = await mkdtemp(join(tmpdir(), 'motion-audio-'));
  try {
    await writeFile(join(cwd, 'audio'), Buffer.concat(chunks), { signal });
    const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), [
      '-nostdin', '-v', 'error', '-threads', '1', '-protocol_whitelist', 'file',
      '-format_whitelist', 'wav,mp3,aac,flac,ogg,mov,matroska,webm', '-i', 'audio',
      '-map', '0:a:0', '-vn', '-t', String(duration), '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1',
    ], { cwd, signal, timeout: 10000, killSignal: 'SIGKILL', encoding: 'buffer', maxBuffer: 480000 });
    const levels: number[] = [];
    for (let i = 0; i + 320 <= stdout.length; i += 320) {
      let energy = 0;
      for (let j = i; j < i + 320; j += 2) energy += (stdout.readInt16LE(j) / 32768) ** 2;
      levels.push(Math.sqrt(energy / 160));
    }
    return envelopeStarts(levels, count);
  } finally { await rm(cwd, { recursive: true, force: true }); }
}
