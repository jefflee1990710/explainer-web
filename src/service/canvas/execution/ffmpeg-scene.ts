import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ffmpegStderr, runFfmpeg } from '@/service/reel/concat';
import { SCENE_SETTINGS, sceneIssues } from '../catalog/ffmpeg-scene-model';
import { parseMediaProbe } from '../core/media-meta';
import { assertAllowedCanvasMediaUrl } from './media-url-guard';

// Use integer milliseconds so adjacent boundaries match exactly, including the tail.
export function sceneRanges(cuts: number[], duration: number, minSec: number): string {
  const end = Math.round(duration * 1000);
  const min = Math.ceil(minSec * 1000);
  let start = 0;
  const ranges: string[] = [];
  for (const sec of cuts) {
    const cut = Math.round(sec * 1000);
    if (!Number.isFinite(cut) || cut - start < min || end - cut < min) continue;
    ranges.push(`${start / 1000}-${cut / 1000}`);
    start = cut;
  }
  return [...ranges, `${start / 1000}-${end / 1000}`].join(', ');
}

export async function detectSceneFile(dir: string, params: Record<string, unknown>) {
  const issues = sceneIssues(params);
  if (issues.length) throw new Error(issues.join(' '));
  const [threshold, minSec] = SCENE_SETTINGS.map(s => Number(params[s.key] ?? s.def));
  const input = ['-protocol_whitelist', 'file', '-i', 'input.mp4'];
  const probe = parseMediaProbe(await ffmpegStderr(dir, input, 15000));
  if (!probe.hasVideo || !probe.durationSec) throw new Error('無法讀取影片或片長');
  // Preserve source timestamps through scaling. Only selected frames emit metadata.
  const filter = `setpts=PTS-STARTPTS,scale='min(480,iw)':-2,select='gt(scene,${threshold})',metadata=print:file=cuts.txt`;
  await runFfmpeg(dir, ['-nostats', '-v', 'error', ...input, '-map', '0:v:0', '-vf', filter, '-f', 'null', '-'], 120000);
  const log = await readFile(join(dir, 'cuts.txt'), 'utf8');
  const cuts = Array.from(log.matchAll(/pts_time:\s*(\S+)/g), m => Number(m[1]));
  return sceneRanges(cuts, probe.durationSec, minSec);
}

export async function detectScenes(url: string, params: Record<string, unknown>) {
  assertAllowedCanvasMediaUrl(url);
  const dir = await mkdtemp(join(tmpdir(), 'canvas-scenes-'));
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (!res.ok || !res.body) throw new Error(`無法下載影片（HTTP ${res.status}）`);
    await pipeline(res.body as unknown as AsyncIterable<Uint8Array>, createWriteStream(join(dir, 'input.mp4')));
    return await detectSceneFile(dir, params);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
