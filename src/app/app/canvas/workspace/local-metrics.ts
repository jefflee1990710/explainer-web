type MetricEvent = 'preview' | 'export' | 'connected' | 'rejected';

// Numeric aggregates only. No graph, URL, DOM target or user identifier is retained.
export function createMetrics(now = () => performance.now()) {
  const start = now();
  let previewMs: number | null = null;
  let exportMs: number | null = null;
  let connected = 0, rejected = 0, transferBytes = 0;
  const frames: number[] = [];
  return {
    event(kind: MetricEvent) {
      if (kind === 'preview') previewMs ??= Math.round(now() - start);
      if (kind === 'export') exportMs ??= Math.round(now() - start);
      if (kind === 'connected') connected++;
      if (kind === 'rejected') rejected++;
    },
    bytes(size: number) { if (Number.isFinite(size) && size > 0) transferBytes += size; },
    frame(ms: number) {
      if (!Number.isFinite(ms) || ms < 0) return;
      if (frames.length >= 200) frames.shift();
      frames.push(Math.round(ms));
    },
    snapshot() {
      const sorted = [...frames].sort((a, b) => a - b);
      return { previewMs, exportMs, connected, rejected, transferBytes,
        frameP95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null, samples: sorted.length };
    },
  };
}

let active: ReturnType<typeof createMetrics> | undefined;
export const canvasMetrics = {
  start() { return active = createMetrics(); },
  stop() { active = undefined; },
  current: () => active,
  event(kind: MetricEvent) { active?.event(kind); },
};
