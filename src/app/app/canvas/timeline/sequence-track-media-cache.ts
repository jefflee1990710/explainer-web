"use client";

import type { TrackWaveform } from "./sequence-track-sampling";

const MAX_ENTRIES = 48;
const MAX_DOWNLOAD_BYTES = 24 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 600;
const FAILURE_TTL_MS = 60_000;
type CachedValue = TrackWaveform | string[];
type Entry = { promise: Promise<CachedValue | null>; settled: boolean; failedAt?: number };
const cache = new Map<string, Entry>();
const queue: Array<() => Promise<void>> = [];
let active = 0;

// At most two decoders run together. Pending entries are never evicted or duplicated.
function drain() {
  while (active < 2 && queue.length) {
    const task = queue.shift()!;
    active += 1;
    void task().finally(() => { active -= 1; drain(); });
  }
}

function cached<T extends CachedValue>(key: string, load: () => Promise<T>): Promise<T | null> {
  const existing = cache.get(key);
  if (existing && (!existing.failedAt || Date.now() - existing.failedAt < FAILURE_TTL_MS)) {
    cache.delete(key);
    cache.set(key, existing);
    return existing.promise as Promise<T | null>;
  }
  cache.delete(key);
  if (cache.size >= MAX_ENTRIES) {
    const oldest = [...cache].find(([, entry]) => entry.settled);
    if (!oldest) return Promise.resolve(null);
    cache.delete(oldest[0]);
  }
  let resolve!: (value: T | null) => void;
  const promise = new Promise<T | null>((done) => { resolve = done; });
  const entry: Entry = { promise, settled: false };
  cache.set(key, entry);
  queue.push(async () => {
    try { resolve(await load()); }
    catch { entry.failedAt = Date.now(); resolve(null); }
    finally { entry.settled = true; }
  });
  drain();
  return promise;
}

// Stream with a byte ceiling, including servers that omit Content-Length.
async function audioBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel();
    throw new Error("Audio preview exceeds download limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Audio preview has no stream");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_DOWNLOAD_BYTES) throw new Error("Audio preview exceeds download limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes.buffer;
}

export function loadTrackWaveform(url: string, durationSec?: number): Promise<TrackWaveform | null> {
  if (durationSec !== undefined && durationSec > MAX_AUDIO_SECONDS) return Promise.resolve(null);
  return cached(`audio:${url}`, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      // Offline decoding never starts audible playback and keeps the decoded sample rate low.
      const context = new OfflineAudioContext(1, 1, 12_000);
      const buffer = await context.decodeAudioData(await audioBytes(url, controller.signal));
      if (buffer.duration > MAX_AUDIO_SECONDS || !buffer.length) throw new Error("Audio preview exceeds duration limit");
      const count = Math.min(60_000, Math.ceil(buffer.duration * 100));
      const peaks = new Float32Array(count);
      for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        const samples = buffer.getChannelData(channel);
        for (let index = 0; index < samples.length; index += 1) {
          const bucket = Math.min(count - 1, Math.floor(index * count / samples.length));
          peaks[bucket] = Math.max(peaks[bucket], Math.abs(samples[index]));
        }
      }
      return { durationSec: buffer.duration, peaks };
    } finally { clearTimeout(timeout); }
  });
}

export function mediaEvent(video: HTMLVideoElement, event: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(event, done);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("Video preview unavailable")); };
    video.addEventListener(event, done, { once: true });
    video.addEventListener("error", fail, { once: true });
    signal.addEventListener("abort", fail, { once: true });
    if (signal.aborted) fail();
  });
}

export function loadTrackThumbnails(url: string, times: readonly number[]): Promise<string[] | null> {
  return cached(`video:${JSON.stringify([url, times])}`, async () => {
    const video = document.createElement("video");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    video.crossOrigin = "anonymous";
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    try {
      const loaded = mediaEvent(video, "loadeddata", controller.signal);
      video.src = url;
      video.load();
      await loaded;
      if (!Number.isFinite(video.duration) || !video.videoWidth) throw new Error("Invalid video preview");
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 54;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas preview unavailable");
      const images: string[] = [];
      for (const time of times.slice(0, 12)) {
        const target = Math.max(0, Math.min(time, video.duration - 0.001));
        if (Math.abs(video.currentTime - target) > 0.0001) {
          const seeked = mediaEvent(video, "seeked", controller.signal);
          video.currentTime = target;
          await seeked;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        images.push(canvas.toDataURL("image/jpeg", 0.55));
      }
      return images;
    } finally {
      clearTimeout(timeout);
      video.removeAttribute("src");
      video.load();
    }
  });
}
