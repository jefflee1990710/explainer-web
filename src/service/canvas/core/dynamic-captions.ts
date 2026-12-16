import type { CanvasCaptionCue as Cue } from "@/model/canvas";

export type DynamicOptions = { mode?: string; color?: string; timed?: readonly Cue[] };
const cs = (seconds: number) => Math.round(seconds * 100);
const key = (cue: Cue) => `${Math.round(cue.start * 1000)}:${Math.round(cue.end * 1000)}:${cue.text}`;

// Only unchanged cues can borrow the original Scribe word boundaries.
function wordsFor(cue: Cue, original?: Cue) {
  const words = original?.words;
  if (words?.length && words.every((word, i) =>
    word.from >= (words[i - 1]?.to ?? 0) && word.to > word.from && word.to <= cue.text.length &&
    cs(word.start) >= cs(words[i - 1]?.end ?? cue.start) && cs(word.end) <= cs(cue.end) &&
    cs(word.end) > cs(word.start))) return words;

  // SRT has no word clock. Split Han characters and whitespace-delimited speech evenly.
  const matches = Array.from(cue.text.matchAll(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu));
  const at = (i: number) => cue.start + (cue.end - cue.start) * i / matches.length;
  return matches.map((m, i) => ({ from: m.index, to: m.index + m[0].length, start: at(i), end: at(i + 1) }));
}

// Build the timing index once for both Sequence preview and libass export.
export function captionWordResolver(mode?: string, timed?: readonly Cue[]) {
  const dynamic = mode === 'active-word' || mode === 'karaoke';
  const index = dynamic ? new Map(timed?.map(cue => [key(cue), cue])) : undefined;
  return (cue: Cue) => index && cue.text.length <= 1024 ? wordsFor(cue, index.get(key(cue))) : undefined;
}

export const DEFAULT_ACTIVE_COLOR = '#00FF88';

export function subtitleEvents(
  cues: readonly Cue[], options: DynamicOptions | undefined, primary: string,
  escape: (text: string) => string, stamp: (seconds: number) => string,
): string {
  const line = (start: number, end: number, text: string) =>
    `Dialogue: 0,${stamp(start)},${stamp(end)},Default,,0,0,0,,${text}`;
  const mode = options?.mode;
  const resolveWords = captionWordResolver(mode, options?.timed);
  const rgb = options?.color && /^#[\da-f]{6}$/i.test(options.color) ? options.color : DEFAULT_ACTIVE_COLOR;
  const color = `&H${rgb.slice(5)}${rgb.slice(3, 5)}${rgb.slice(1, 3)}&`;
  return cues.flatMap(cue => {
    const text = cue.text;
    const plain = escape(text);
    const words = resolveWords(cue);
    if (!words?.length) return [line(cue.start, cue.end, plain)];
    let cursor = cue.start;
    let offset = 0;
    const events: string[] = [];
    let karaoke = `{\\1c${color}\\2c&H${primary.slice(-6)}&}`;
    for (const word of words) {
      const gap = cs(word.start) - cs(cursor);
      const duration = cs(word.end) - cs(word.start);
      const token = escape(text.slice(word.from, word.to));
      if (mode === "karaoke") {
        if (gap) karaoke += `{\\k${gap}}`;
        karaoke += `${escape(text.slice(offset, word.from))}{\\kf${duration}}${token}`;
        offset = word.to;
      } else {
        if (gap) events.push(line(cursor, word.start, plain));
        if (duration) events.push(line(word.start, word.end,
          `${escape(text.slice(0, word.from))}{\\1c${color}}${token}{\\1c}${escape(text.slice(word.to))}`));
      }
      cursor = word.end;
    }
    if (mode === "karaoke") return [line(cue.start, cue.end, karaoke + escape(text.slice(offset)))];
    if (cs(cursor) < cs(cue.end)) events.push(line(cursor, cue.end, plain));
    return events;
  }).join("\n");
}
