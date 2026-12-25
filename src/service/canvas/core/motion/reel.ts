import { parseMotionScene, type MotionScene } from './scene';

export const REEL_DEFAULT_BPM = 120;

// Share validation between graph preflight and execution, including legacy saved nodes.
export function reelSettings(params: Record<string, unknown>, hyperframes: boolean) {
  const mode = params.motionMode ?? 'standard';
  const bpm = params.motionBpm ?? REEL_DEFAULT_BPM;
  if ((!hyperframes && (params.motionMode !== undefined || params.motionBpm !== undefined)) || (typeof mode !== 'string' || !['standard', 'reel'].includes(mode))) {
    throw Error('motionMode must be standard or reel on HyperFrames only.');
  }
  if (typeof bpm !== 'number' || !Number.isInteger(bpm) || bpm < 40 || bpm > 240) throw Error('motionBpm must be an integer from 40 to 240.');
  return { enabled: hyperframes && mode === 'reel', bpm };
}

// Quantize AI timing to quarter beats and actual output frames. Preserve the exact end hold.
export function alignReelScene(raw: MotionScene, duration: number, fps: number, bpm: number) {
  reelSettings({ motionBpm: bpm }, true);
  if (!Number.isInteger(duration) || duration < 1 || duration > 30 || ![24, 30, 60].includes(fps)) throw Error('Invalid reel timing');
  const scene = parseMotionScene(raw);
  const quarterBeat = 60 / bpm / 4;
  return parseMotionScene({ ...scene, elements: scene.elements.map(element => {
    if (!element.keyframes) return element;
    const frames = new Map<number, NonNullable<typeof element.keyframes>[number]>();
    for (const frame of element.keyframes) {
      if (frame.time > duration) throw Error('Reel keyframe exceeds duration');
      const time = frame.time === duration ? duration : Math.min(duration,
        Math.round(Math.round(frame.time / quarterBeat) * quarterBeat * fps) / fps);
      // Merge properties when two AI keys land on the same frame, keeping the later value.
      frames.set(time, { ...frames.get(time), ...frame, time });
    }
    return { ...element, keyframes: [...frames.values()].sort((a, b) => a.time - b.time) };
  }) });
}
