import { parseMotionScene } from '@/service/canvas/core/motion/scene';

export type Scene = ReturnType<typeof parseMotionScene>;
export type Layer = Scene['elements'][number];
export type Frame = NonNullable<Layer['keyframes']>[number];

// Only validated scene data may reach the renderer or leave the editor.
export function validated(raw: unknown): Scene | null {
  try {
    return parseMotionScene(raw);
  } catch {
    return null;
  }
}

export function addLayer(scene: Scene, type: 'text' | 'rect' | 'circle', isZh: boolean): Layer {
  const x = Math.round(scene.width / 2);
  const y = Math.round(scene.height / 2);
  const size = Math.max(1, Math.round(Math.min(x, y) / 5));
  let n = scene.elements.length + 1;
  while (scene.elements.some(layer => layer.id === `${type}-${n}`)) n++;
  const base = { id: `${type}-${n}`, x, y, fill: '#c6f24b' };
  if (type === 'rect') return { ...base, type, x: x - size, y: y - size, width: size * 2, height: size * 2 };
  if (type === 'circle') return { ...base, type, r: size };
  return { ...base, type, text: isZh ? '文字' : 'Text', fontSize: size, textAnchor: 'middle' };
}

// A second edit at the same playhead updates the existing key, never a duplicate.
export function editFrame(layer: Layer, time: number, patch: Partial<Frame> | null): Layer {
  const keys = layer.keyframes ?? [];
  const next = keys.filter(key => key.time !== time);
  if (patch) {
    const prior = keys.find(key => key.time === time);
    // Leave other sparse tracks unchanged when inserting a key.
    next.push({ ...prior, ...patch, time });
    next.sort((a, b) => a.time - b.time);
  }
  const result: Layer = { ...layer, keyframes: next };
  if (!next.length) delete result.keyframes;
  return result;
}
