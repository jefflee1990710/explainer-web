import { AudioScan, isBlack, palette, readLimited, type Finding } from './lightbox-analysis';
import type { CanvasLightboxItem } from './nodes/port-colors';

export type ScanResult = { colors: string[]; findings: Finding[]; notes: string[] };

export async function scanPreview(item: CanvasLightboxItem, signal: AbortSignal): Promise<ScanResult> {
  const result: ScanResult = { colors: [], findings: [], notes: [] };
  const limit = (item.kind === 'image' ? 16 : 64) * 1048576;
  signal.throwIfAborted();
  const response = await fetch(item.url, { signal, mode: 'cors' });
  const blob = await readLimited(response, limit, signal);
  signal.throwIfAborted();
  if (item.kind === 'image') {
    const image = await createImageBitmap(blob, { resizeWidth: 128, resizeHeight: 128 });
    try {
      signal.throwIfAborted();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(image, 0, 0, 128, 128);
      result.colors = palette(ctx.getImageData(0, 0, 128, 128).data);
      if (!result.colors.length) result.notes.push('No opaque colors found.');
      return result;
    } finally {
      image.close();
    }
  }

  const { Input, ALL_FORMATS, HLS, BlobSource, CanvasSink, AudioBufferSink } = await import('mediabunny');
  signal.throwIfAborted();
  // Decode only the bounded local file. Never follow playlist references.
  const input = new Input({ formats: ALL_FORMATS.filter(f => f !== HLS), source: new BlobSource(blob) });
  const dispose = () => input.dispose();
  signal.addEventListener('abort', dispose, {once:true});
  try {
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0 || duration > 300) {
      result.notes.push('Local checks require a known duration of up to 5 minutes.');
      return result;
    }
    if (item.kind === 'video') {
      try {
        const video = await input.getPrimaryVideoTrack();
        if (!video || !(await video.canDecode())) throw new Error();
        if (await video.getDisplayWidth() * await video.getDisplayHeight() > 9000000) {
          result.notes.push('Black frame check skipped above 9 MP.');
        } else {
          const sink = new CanvasSink(video, { width: 64, height: 36, fit: 'fill', poolSize: 1 });
          const count = Math.min(240, Math.ceil(duration * 4));
          const times = Array.from({length: count}, (_, i) => i * duration / count);
          let checked = 0;
          let last = -Infinity;
          for await (const frame of sink.canvasesAtTimestamps(times)) {
            signal.throwIfAborted();
            if (!frame || frame.timestamp === last) continue;
            last = frame.timestamp;
            const ctx = frame.canvas.getContext('2d');
            if (!ctx) throw new Error();
            checked++;
            if (isBlack(ctx.getImageData(0, 0, 64, 36).data)) {
              result.findings.push({label:'Black frame', start: Math.max(0, last)});
            }
          }
          result.notes.push(`${checked} frames sampled for near-black. Short flashes may be missed.`);
        }
      } catch {
        signal.throwIfAborted();
        result.notes.push('Video check incomplete. This browser may not support the codec.');
      }
    }
    try {
      const audio = await input.getPrimaryAudioTrack();
      if (!audio) result.notes.push('No audio track found.');
      else if (await audio.getNumberOfChannels() > 8 || await audio.getSampleRate() > 96000) {
        result.notes.push('Audio check supports up to 8 channels and 96 kHz.');
      } else {
        if (!(await audio.canDecode())) throw new Error();
        const scan = new AudioScan();
        const sink = new AudioBufferSink(audio);
        for await (const {buffer, timestamp} of sink.buffers(0, duration)) {
          signal.throwIfAborted();
          const channels = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
          scan.add(channels, buffer.sampleRate, Math.max(0, timestamp));
        }
        const findings = scan.finish();
        result.findings.push(...findings);
        result.notes.push(findings.length ? 'Sample peak · Silence below −60 dBFS for ≥0.5 s · Clipping risk at ≥99.9% full scale.' : 'No decoded audio samples.');
        if (scan.truncated) result.notes.push('Showing the first 100 audio warnings.');
      }
    } catch {
      signal.throwIfAborted();
      result.notes.push('Audio check unavailable. This browser may not support the codec.');
    }
    result.findings.sort((a,b) => a.start - b.start);
    return result;
  } finally {
    signal.removeEventListener('abort', dispose);
    if (!signal.aborted) dispose();
  }
}
