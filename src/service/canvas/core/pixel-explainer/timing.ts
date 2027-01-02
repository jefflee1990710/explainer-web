// Narration timing for 8-bit explainers: estimates, TTS captions and shot cuts.

import type { CanvasCaptionCue } from '@/model/canvas';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const spoken = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
const round = (n: number) => Math.round(n * 1000) / 1000;

// Measured ElevenLabs narrator pace in spoken units per second.
export const SPEECH_RATE = { en: 2.7, yue: 4, 'zh-TW': 4.2, 'zh-CN': 4.2, ja: 5, ko: 4.9 } as const;
export type PixelLanguage = keyof typeof SPEECH_RATE;

export function speechUnits(text: string, language: PixelLanguage): number {
  if (language === 'en') return text.split(/\s+/).filter(word => spoken(word)).length;
  const words = text.match(/[A-Za-z]+|\d+/g)?.length ?? 0;
  return spoken(text.replace(/[A-Za-z]+|\d+/g, '')) + words * 2;
}

export function estimateSpeechSec(text: string, language: PixelLanguage): number {
  const pauses = text.match(/\.{3,}|…+/g)?.length ?? 0;
  return speechUnits(text, language) / SPEECH_RATE[language] + pauses * 0.25;
}

// TTS drops a leading "Name:" label and wrapping quotes, so narration avoids both.
export function cleanNarration(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/^([A-Za-z\u4e00-\u9fa5][\w\u4e00-\u9fa5\s-]{0,24}):\s*/, '$1, ')
    .replace(/^["“「](.*)["”」]$/, '$1');
}

type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };

// Splits one narration line into short caption phrases at punctuation, then by width.
function phrases(line: string): string[] {
  const cjk = CJK.test(line);
  const width = (s: string) => cjk ? [...s].reduce((n, ch) => n + (CJK.test(ch) ? 1 : 0.55), 0) : s.length;
  const max = cjk ? 13 : /\p{Script=Hangul}/u.test(line) ? 16 : 30;
  const parts = line.split(/(?<=[，。！？!?；;、…]|,(?!\d)|\.(?=\s|$)|\.\.)(?![，。！？!?；;、….])/u);
  const out: string[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!spoken(part)) continue;
    const pieces = Math.ceil(width(part) / max);
    if (pieces <= 1) { out.push(part); continue; }
    // Break between words, keeping trailing punctuation with the word before it.
    const tokens = cjk ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(part)].reduce<string[]>((list, { segment, isWordLike }) => {
      if ((!isWordLike || /^[をのはがにへとでもやてたし的嘅了咗着著嗎吗呢吧啊啦喇囉]$/.test(segment)) && list.length) list[list.length - 1] += segment; else list.push(segment);
      return list;
    }, []) : part.match(/\S+\s*/g) ?? [part];
    let rest = tokens;
    for (let left = pieces; left > 1 && rest.length > 1; left--) {
      const target = width(rest.join('')) / left;
      let cut = 1, used = width(rest[0]!);
      // Take the word boundary closest to an even share.
      while (cut < rest.length - 1 && Math.abs(used + width(rest[cut]!) - target) < Math.abs(used - target)) used += width(rest[cut++]!);
      out.push(rest.slice(0, cut).join('').trim());
      rest = rest.slice(cut);
    }
    out.push(rest.join('').trim());
  }
  // Merge fragments too short to read on their own.
  const merged: string[] = [];
  for (const part of out) {
    const last = merged.at(-1);
    const joined = last === undefined ? part : `${last}${cjk ? '' : ' '}${part}`;
    if (last !== undefined && width(last) < max / 3 && width(joined) <= max) merged[merged.length - 1] = joined;
    else merged.push(part);
  }
  return merged;
}

// Captions keep the script's own spelling; TTS may substitute homophones of equal length.
export function narrationCues(script: string, alignment: Alignment | undefined, durationSec: number, speed = 1): CanvasCaptionCue[] {
  const list = script.split('\n').flatMap(phrases);
  const total = list.reduce((n, p) => n + spoken(p), 0);
  if (!total) return [];
  const times = (alignment?.characters ?? []).flatMap((ch, i) => spoken(ch)
    ? [{ start: (alignment!.character_start_times_seconds[i] ?? 0) / speed, end: (alignment!.character_end_times_seconds[i] ?? 0) / speed }] : []);
  const at = (index: number, edge: 'start' | 'end') => {
    if (!times.length) return durationSec * (index + (edge === 'end' ? 1 : 0)) / total;
    const mapped = Math.min(times.length - 1, Math.floor(index * times.length / total));
    return Math.min(durationSec, Math.max(0, times[mapped]![edge]));
  };
  let index = 0;
  return list.map(part => {
    const count = spoken(part);
    const start = at(index, 'start');
    const end = Math.max(start + 0.1, at(index + count - 1, 'end'));
    index += count;
    return { start: round(start), end: round(end), text: part.replace(/[,，。、；;.]+$/u, m => m.length > 1 ? m : '') };
  });
}

// Finds when each narration line starts by walking the spoken characters of the cues.
export function lineStarts(lines: string[], cues: readonly CanvasCaptionCue[] | undefined, durationSec: number): number[] {
  const counts = lines.map(line => spoken(cleanNarration(line)));
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const cueTotal = cues?.reduce((n, c) => n + spoken(c.text), 0) ?? 0;
  let before = 0;
  return counts.map(count => {
    const share = before / total;
    before += count;
    if (!cues?.length || !cueTotal) return share * durationSec;
    let seen = 0;
    for (const cue of cues) {
      const size = spoken(cue.text);
      if ((seen + size) / cueTotal > share + 0.5 / cueTotal) return cue.start + (cue.end - cue.start) * Math.max(0, share * cueTotal - seen) / size;
      seen += size;
    }
    return durationSec;
  });
}

export const VOICE_LEAD = 0.2;
export const MAX_SCENE_SEC = 45;
const MIN_SCENE_SEC = 10;

export const narrationTooLong = (voiceSec: number) => VOICE_LEAD + voiceSec > MAX_SCENE_SEC - 0.2;

// Whole-second back-to-back cuts: at least 2s per shot and 3s for the final hold.
export function sceneCuts(voiceSec: number, starts: number[]): number[] {
  const total = Math.min(MAX_SCENE_SEC, Math.max(MIN_SCENE_SEC, Math.ceil(VOICE_LEAD + voiceSec + 0.4)));
  const cuts = [0];
  for (let i = 1; i < starts.length; i++) {
    const latest = total - 3 - 2 * (starts.length - 1 - i);
    cuts.push(Math.min(latest, Math.max(cuts[i - 1]! + 2, Math.round(VOICE_LEAD + starts[i]!))));
  }
  return [...cuts, total];
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
