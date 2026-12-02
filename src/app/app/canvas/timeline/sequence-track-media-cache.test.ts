import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTrackThumbnails, loadTrackWaveform } from "./sequence-track-media-cache";

// Provider-free mocks verify shared work and failure limits without fetching media.
test("waveform cache deduplicates, limits concurrency, and remembers failures", async () => {
  const originalFetch = globalThis.fetch;
  const originalContext = globalThis.OfflineAudioContext;
  let requests = 0;
  let active = 0;
  let maxActive = 0;
  let decoded = 0;
  const release: Array<() => void> = [];
  class MockOfflineAudioContext {
    async decodeAudioData() {
      decoded += 1;
      return { duration: 1, length: 4, numberOfChannels: 1, getChannelData: () => Float32Array.from([0, 0.5, -1, 0]) };
    }
  }
  globalThis.OfflineAudioContext = MockOfflineAudioContext as unknown as typeof OfflineAudioContext;
  globalThis.fetch = (async (input) => {
    requests += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise<void>((resolve) => release.push(resolve));
    active -= 1;
    if (String(input).includes("failure")) throw new Error("CORS blocked");
    if (String(input).includes("oversize")) return new Response(new Uint8Array(1), { headers: { "content-length": String(30 * 1024 * 1024) } });
    return new Response(new Uint8Array(4));
  }) as typeof fetch;
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    const first = loadTrackWaveform("mock:first");
    assert.equal(first, loadTrackWaveform("mock:first"));
    const second = loadTrackWaveform("mock:second");
    const third = loadTrackWaveform("mock:third");
    assert.equal(requests, 2);
    release.shift()!();
    release.shift()!();
    await flush();
    release.shift()!();
    const results = await Promise.all([first, second, third]);
    assert.equal(maxActive, 2);
    assert.equal(results[0]?.peaks[50], 1);
    assert.equal(await loadTrackWaveform("mock:first"), results[0]);
    assert.equal(requests, 3);

    const failed = loadTrackWaveform("mock:failure");
    release.shift()!();
    assert.equal(await failed, null);
    assert.equal(await loadTrackWaveform("mock:failure"), null);
    assert.equal(requests, 4);

    const oversized = loadTrackWaveform("mock:oversize");
    release.shift()!();
    assert.equal(await oversized, null);
    assert.equal(decoded, 3);
    assert.equal(await loadTrackWaveform("mock:long", 601), null);
    assert.equal(requests, 5);
    // No DOM in Node is handled as an unavailable preview.
    assert.equal(await loadTrackThumbnails("mock:video", [1]), null);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.OfflineAudioContext = originalContext;
  }
});
