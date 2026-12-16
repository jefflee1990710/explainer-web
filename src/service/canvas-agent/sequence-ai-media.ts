import { createHash } from 'node:crypto';
import type { UserModelMessage } from 'ai';
import type { CanvasSequence } from '@/model/canvas-sequence';
import { audioItemSec, timelineBeats, type PlacedClip } from '@/service/canvas/core/sequence';
import type { analyzeAudioBeats } from '@/service/canvas/execution/beat-analysis';
import type { inspectionSamples } from './inspect-output-media';

export type AnalysisDeps = { sample: typeof inspectionSamples; beats: typeof analyzeAudioBeats; now: () => number };
export type Source = { ref: string; kind: string; url: string; version: string; label?: string; durationSec?: number };
type Context = { user: string; canvasId: string; nodeId: string; seq: CanvasSequence; startSec: number; endSec: number;
  auto: boolean; instruction: string; clips: PlacedClip[]; sources: Map<string, Source> };

// Per-process cache of bounded JPEG sets or DSP results. Never cache permissions or model replies.
function cache<T>(now: () => number, limit: number) {
  const entries = new Map<string, { expires: number; result: Promise<T> }>();
  return (identity: unknown[], load: () => Promise<T>) => {
    const key = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    const time = now();
    for (const [id, entry] of entries) if (entry.expires <= time) entries.delete(id);
    const hit = entries.get(key);
    if (hit) return hit.result;
    if (entries.size >= limit) entries.delete(entries.keys().next().value!);
    const result = load();
    entries.set(key, { expires: time + 300_000, result });
    result.catch(() => { if (entries.get(key)?.result === result) entries.delete(key); });
    return result;
  };
}

export function createSequenceAnalysis(deps: AnalysisDeps) {
  const frames = cache<Awaited<ReturnType<typeof inspectionSamples>>>(deps.now, 8);
  const grids = cache<Awaited<ReturnType<typeof analyzeAudioBeats>>>(deps.now, 32);
  const identity = (ctx: Context, src: Source) => [ctx.user, ctx.canvasId, ctx.nodeId, src.ref, src.version, src.url];

  async function visual(ctx: Context) {
    const content: Exclude<UserModelMessage['content'], string> = [];
    const signal = AbortSignal.timeout(18_000);
    // Spread two inspection windows across the selection. Convert source timestamps back to timeline time.
    const windows = ctx.clips.flatMap(c => {
      const start = c.inSec + (Math.max(c.start, ctx.startSec) - c.start) * c.clip.speed;
      const end = Math.min(c.outSec, c.inSec + (Math.min(c.end, ctx.endSec) - c.start) * c.clip.speed);
      if (end <= start) return [];
      return [start, ...(end - start > 120 ? [end - 120] : [])].map(startSec => ({ c, interval: { startSec, endSec: Math.min(end, startSec + 120) } }));
    });
    for (const { c, interval } of windows.filter((_, i) => i === 0 || i === windows.length - 1)) {
      if (signal.aborted) break;
      const src = ctx.sources.get(c.clip.ref)!;
      const samples = await frames([...identity(ctx, src), interval], () => deps.sample({ kind: 'video', url: src.url, interval }, fetch, signal)).catch(() => []);
      for (const { jpeg, seconds } of samples) {
        if (seconds === undefined) continue;
        const at = Math.round((c.start + (seconds - c.inSec) / c.clip.speed) * 1000) / 1000;
        content.push({ type: 'text', text: `Base video ${src.ref}, timeline ${at}s` }, { type: 'file', mediaType: 'image/jpeg', data: jpeg });
      }
    }
    return content;
  }

  async function rhythm(ctx: Context) {
    if (!ctx.auto && !/beat|rhythm|music|sync|節拍|節奏|音樂|卡點/i.test(ctx.instruction)) return [];
    const active = ctx.seq.tracks.audio.filter(item => item.startSec < ctx.endSec &&
      item.startSec + audioItemSec(item, ctx.sources.get(item.ref)?.durationSec, ctx.endSec) > ctx.startSec);
    const item = active.find(a => a.beats?.length) ?? active.find(a => a.startSec === 0) ?? active[0];
    if (!item) return [];
    const src = ctx.sources.get(item.ref)!;
    const grid = await grids(identity(ctx, src), () => deps.beats(src.url)).catch(() => null);
    if (!grid) return [];
    return timelineBeats({ ...item, beats: grid.beats }, ctx.endSec, src.durationSec)
      .filter(t => t > ctx.startSec && t < ctx.endSec).slice(0, 1500);
  }
  return (ctx: Context) => Promise.all([visual(ctx), rhythm(ctx)]);
}
