const activeSeconds = [3, 10, 30];
const depths = [25, 50, 75, 100];

// One instance per landing. Check elapsed time even when a timer was delayed.
export function landingMetrics(emit: (name: string, params?: Record<string, number>) => void) {
  let started: number | undefined;
  let durationMs = 0;
  let maxScrollPercent = 0;
  let milestone = 0;
  const sent = new Set<string>();

  function once(name: string, params?: Record<string, number>) {
    if (sent.has(name)) return;
    sent.add(name);
    emit(name, params);
  }

  function update(now: number, visible: boolean) {
    if (started !== undefined) durationMs += now - started;
    started = visible ? now : undefined;
    while (milestone < activeSeconds.length && durationMs >= activeSeconds[milestone] * 1000) {
      once(`landing_active_${activeSeconds[milestone++]}s`);
    }
    if (visible && milestone < activeSeconds.length) return activeSeconds[milestone] * 1000 - durationMs;
  }

  function scroll(top: number, range: number) {
    if (started === undefined || range <= 0 || top <= 0) return;
    // Browsers expose fractional offsets but round document dimensions.
    const percent = range - top <= 1 ? 100 : Math.floor(top * 100 / range);
    for (const depth of depths) {
      if (maxScrollPercent < depth && percent >= depth) emit('scroll_depth', { percent: depth });
    }
    maxScrollPercent = Math.max(maxScrollPercent, percent);
  }

  function exit(now: number) {
    update(now, false);
    if (sent.has('landing_visible')) once('landing_exit', { durationMs: Math.round(durationMs), maxScrollPercent });
  }

  return { once, update, scroll, exit };
}
