// Source-time mapping shared by the filmstrip and waveform renderers.
export type TrackMediaWindow = {
  inSec: number;
  outSec: number;
  durationSec: number;
  speed?: number;
  loop?: boolean;
};

export function trackSourceTime(window: TrackMediaWindow, timelineSec: number): number {
  const span = Math.max(0, window.outSec - window.inSec);
  const elapsed = Math.max(0, timelineSec) * (window.speed ?? 1);
  if (!span) return window.inSec;
  return window.inSec + (window.loop ? elapsed % span : Math.min(span, elapsed));
}

export function trackThumbnailTimes(window: TrackMediaWindow, count: number): number[] {
  return Array.from({ length: count }, (_, index) =>
    trackSourceTime(window, window.durationSec * (index + 0.5) / count),
  );
}

export type TrackWaveform = { durationSec: number; peaks: Float32Array };

// Aggregate complete source intervals so fast playback still retains short transients.
export function trackWaveformBars(summary: TrackWaveform, window: TrackMediaWindow, count: number): number[] {
  const span = Math.max(0, window.outSec - window.inSec);
  const rate = summary.peaks.length / summary.durationSec;
  const peakBetween = (start: number, end: number) => {
    const first = Math.max(0, Math.floor(start * rate));
    const last = Math.min(summary.peaks.length, Math.ceil(end * rate));
    let peak = 0;
    for (let index = first; index < last; index += 1) peak = Math.max(peak, summary.peaks[index]);
    return peak;
  };
  return Array.from({ length: count }, (_, index) => {
    if (!span || !Number.isFinite(rate)) return 0;
    const start = trackSourceTime(window, index * window.durationSec / count);
    const length = window.durationSec * (window.speed ?? 1) / count;
    if (!window.loop) return peakBetween(start, Math.min(window.outSec, start + length));
    if (length >= span) return peakBetween(window.inSec, window.outSec);
    const end = start + length;
    if (end <= window.outSec) return peakBetween(start, end);
    return Math.max(peakBetween(start, window.outSec), peakBetween(window.inSec, window.inSec + end - window.outSec));
  });
}
