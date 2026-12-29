import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { mediaEvent } from './sequence-track-media-cache';
import type { Region } from '@/model/canvas-sequence';

// Model assets are fetched only when requested. Source frames stay on device.
export async function analysePerson(
  url: string,
  signal: AbortSignal,
  clip?: { start: number; end?: number; speed: number; offset: number },
) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.crossOrigin = 'anonymous';
  const files = await FilesetResolver.forVisionTasks(
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm',
  );
  signal.throwIfAborted();
  const segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: {
      modelAssetPath:
        'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite',
    },
    outputConfidenceMasks: true,
    runningMode: 'VIDEO',
  });
  let recorder: MediaRecorder | undefined;
  try {
    const ready = mediaEvent(v, 'loadeddata', signal);
    v.src = url;
    await ready;
    if (!Number.isFinite(v.duration) || !v.duration) throw Error('Unknown video duration');
    const points: NonNullable<Region['tracking']> = [];
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * ratio);
    canvas.height = Math.round(v.videoHeight * ratio);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const frame = (ms: number) => {
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const result = segmenter.segmentForVideo(canvas, ms);
      try {
        const mask = result.confidenceMasks![0];
        const data = mask.getAsFloat32Array();
        if (clip) {
          let x = 0,
            y = 0,
            n = 0;
          for (let i = 0; i < data.length; i += 4)
            if (data[i] > 0.65) {
              x += i % mask.width;
              y += Math.floor(i / mask.width);
              n++;
            }
          if (n > data.length * 0.001)
            points.push({
              at: clip.offset + ms / 1000,
              x: Math.round((x / n / mask.width) * 100),
              y: Math.round((y / n / mask.height) * 100),
            });
        } else {
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < canvas.width * canvas.height; i++) {
            const mx = Math.floor(((i % canvas.width) * mask.width) / canvas.width),
              my = Math.floor((Math.floor(i / canvas.width) * mask.height) / canvas.height);
            image.data[4 * i + 3] = 255 * data[my * mask.width + mx];
          }
          ctx.putImageData(image, 0, 0);
        }
      } finally {
        result.close();
      }
    };
    if (clip) {
      const length = (Math.min(clip.end ?? v.duration, v.duration) - clip.start) / clip.speed;
      for (let i = 0; i < 120; i++) {
        const t = i * Math.max(0.5, length / 120);
        if (t >= length || t + clip.offset > 600) break;
        signal.throwIfAborted();
        const target = clip.start + t * clip.speed;
        if (Math.abs(v.currentTime - target) > 0.001) {
          const ready = mediaEvent(v, 'seeked', signal);
          v.currentTime = target;
          await ready;
        }
        frame(Math.round(t * 1000));
      }
      if (!points.length) throw Error('No person detected');
      return points;
    }
    const mimeType = 'video/webm;codecs=vp9';
    if (!MediaRecorder.isTypeSupported(mimeType) || v.duration > 120)
      throw Error('Requires VP9 WebM and a video up to 120s');
    recorder = new MediaRecorder(canvas.captureStream(24), { mimeType, videoBitsPerSecond: 4000000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    await v.play();
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const stop = () => {
        if (recorder?.state === 'recording') recorder.stop();
      };
      signal.addEventListener('abort', stop, { once: true });
      recorder!.onerror = reject;
      recorder!.onstop = () => {
        signal.removeEventListener('abort', stop);
        resolve();
      };
      v.onended = stop;
      v.onerror = () => reject(Error('Video decoding failed'));
      recorder!.start();
      const draw = () => {
        if (recorder?.state !== 'recording') return;
        try {
          frame(performance.now());
          v.requestVideoFrameCallback(draw);
        } catch (error) {
          reject(error);
        }
      };
      draw();
    });
    signal.throwIfAborted();
    const file = new Blob(chunks, { type: 'video/webm' });
    if (!file.size) throw Error('Empty recording');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'presenter.webm';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } finally {
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
    segmenter.close();
    v.pause();
    v.removeAttribute('src');
    v.load();
  }
}
