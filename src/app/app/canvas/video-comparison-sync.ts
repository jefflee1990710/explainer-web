type Player = Pick<HTMLVideoElement, 'controls' | 'muted' | 'duration' | 'currentTime' | 'paused' | 'play' | 'pause' | 'seeking' | 'ended' | 'error' | 'addEventListener' | 'removeEventListener'>;
export type ComparisonState = { time: number; duration: number; playing: boolean; failed: boolean };

// The left player is the clock. Limit both players to their shared interval.
export function syncVideos(left: Player, right: Player, report: (state: ComparisonState) => void) {
  const original = { left: left.controls, right: right.controls, muted: right.muted };
  left.controls = right.controls = false;
  right.muted = true;
  let playing = false;
  let attempt = 0;
  let failed = false;
  const duration = () => [left, right].every(v => Number.isFinite(v.duration) && v.duration > 0)
    ? Math.min(left.duration, right.duration) : 0;
  const publish = () => report({ time: Math.min(left.currentTime, duration()), duration: duration(), playing, failed });
  function seek(seconds: number) {
    if (!duration() || !Number.isFinite(seconds)) return;
    const time = Math.max(0, Math.min(seconds, duration()));
    if (left.currentTime !== time) left.currentTime = time;
    if (right.currentTime !== time) right.currentTime = time;
    publish();
  }
  function pause(time = left.currentTime) {
    attempt++;
    playing = false;
    left.pause();
    right.pause();
    seek(time);
    publish();
  }
  function fail() {
    failed = true;
    pause();
  }
  function toggle() {
    if (playing) return pause();
    if (!duration() || left.error || right.error) return;
    seek(left.currentTime >= duration() ? 0 : left.currentTime);
    const id = ++attempt;
    failed = false;
    playing = true;
    publish();
    // Start both inside the user gesture and ignore rejections from superseded plays.
    void Promise.all([left.play(), right.play()]).catch(() => { if (id === attempt) fail(); });
  }
  function update() {
    if (!duration()) return publish();
    if (left.currentTime >= duration() || (playing && right.ended)) return pause(duration());
    if (!right.seeking && Math.abs(left.currentTime - right.currentTime) > (playing ? 0.08 : 0.001)) {
      right.currentTime = left.currentTime;
    }
    publish();
  }
  function interrupted() {
    if (playing && (left.paused || right.paused)) pause(left.ended || right.ended ? duration() : left.currentTime);
  }
  const events = { loadedmetadata: update, durationchange: update, ended: interrupted, pause: interrupted, error: fail };
  for (const player of [left, right]) {
    for (const [name, listener] of Object.entries(events)) player.addEventListener(name, listener);
  }
  left.addEventListener('timeupdate', update);
  left.addEventListener('seeked', update);
  failed = !!(left.error || right.error);
  pause();
  return { toggle, seek, dispose() {
    attempt++;
    left.removeEventListener('timeupdate', update);
    left.removeEventListener('seeked', update);
    for (const player of [left, right]) {
      for (const [name, listener] of Object.entries(events)) player.removeEventListener(name, listener);
      player.pause();
    }
    left.controls = original.left;
    right.controls = original.right;
    right.muted = original.muted;
  } };
}
