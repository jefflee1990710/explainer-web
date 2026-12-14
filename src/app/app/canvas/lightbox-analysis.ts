export type Finding = { label: string; start: number; end?: number };

export function timecode(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
}

// Enforce the byte budget even when Content-Length is absent or misleading.
export async function readLimited(response: Response, limit: number, signal: AbortSignal) {
  if (!response.ok || !response.body) throw new Error('Media unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const tooLarge = new Error(`File too large for local analysis (max ${limit / 1048576} MiB).`);
  try {
    signal.throwIfAborted();
    if (Number(response.headers.get('content-length')) > limit) throw tooLarge;
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw tooLarge;
      chunks.push(new Uint8Array(value));
    }
    return new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function isBlack(pixels: Uint8ClampedArray) {
  let dark = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.max(pixels[i], pixels[i+1], pixels[i+2]) <= 16) dark++;
  }
  return pixels.length > 0 && dark >= pixels.length / 4 * .98;
}

// Rank quantized RGB buckets, then use their actual mean colors.
export function palette(pixels: Uint8ClampedArray) {
  const groups = new Map<number, { count: number; rgb: number[] }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i+3] < 128) continue;
    const key = (pixels[i] >> 5) * 64 + (pixels[i+1] >> 5) * 8 + (pixels[i+2] >> 5);
    const group = groups.get(key) ?? { count: 0, rgb: [0,0,0] };
    group.count++;
    for (let c = 0; c < 3; c++) group.rgb[c] += pixels[i+c];
    groups.set(key, group);
  }
  return [...groups.values()].sort((a,b) => b.count - a.count).slice(0, 6)
    .map(({count, rgb}) => '#' + rgb.map(v => Math.round(v / count).toString(16).padStart(2, '0')).join(''));
}

// Keep only running peaks and ranges across decoder chunks.
export class AudioScan {
  private peak = -1;
  private at = 0;
  private quiet?: number;
  private end = 0;
  private warnings: Finding[] = [];
  private lastClip = -Infinity;
  truncated = false;

  private warn(finding: Finding) {
    if (this.warnings.length < 100) this.warnings.push(finding);
    else this.truncated = true;
  }

  private closeQuiet(end: number) {
    if (this.quiet !== undefined && end - this.quiet >= .5 - 1e-6) {
      this.warn({label: 'Silence', start: this.quiet, end: Math.round(end * 1e6) / 1e6});
    }
    this.quiet = undefined;
  }

  add(channels: Float32Array[], rate: number, start: number) {
    if (Math.abs(start - this.end) > .005) this.closeQuiet(this.end);
    for (let i = 0; i < channels[0].length; i++) {
      let amplitude = 0;
      for (const channel of channels) amplitude = Math.max(amplitude, Math.abs(channel[i]));
      const time = start + i / rate;
      if (amplitude > this.peak) {
        this.peak = amplitude;
        this.at = time;
      }
      if (amplitude < .001) this.quiet ??= time;
      else if (this.quiet !== undefined) this.closeQuiet(time);
      if (amplitude >= .999 && time - this.lastClip >= .25) {
        this.warn({label: 'Clipping risk', start: time});
        this.lastClip = time;
      }
    }
    this.end = start + channels[0].length / rate;
  }

  finish(): Finding[] {
    this.closeQuiet(this.end);
    if (this.peak < 0) return [];
    const db = this.peak ? (20 * Math.log10(this.peak)).toFixed(1) : '−∞';
    return [...this.warnings, {label: `Peak ${db} dBFS`, start: this.at}];
  }
}
