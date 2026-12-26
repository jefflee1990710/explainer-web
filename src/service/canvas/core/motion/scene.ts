import { z } from 'zod';
import { pathLength, polygonLength } from './geometry';

const unit = z.number().min(0).max(1);
const coordinate = z.number().min(-16384).max(16384);
const size = z.number().min(0).max(16384);
const dimension = z.number().int().min(1).max(4096);
const seconds = z.number().min(0).max(30);
const hex = z.string().regex(/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
const background = z.union([hex, z.literal('transparent')]);
const paint = z.union([background, z.literal('none')]);
const transform = { opacity: unit.optional(), rotation: coordinate.optional() };
const keyframe = z.strictObject({
  time: seconds, x: coordinate.optional(), y: coordinate.optional(), ...transform,
  scale: z.number().min(0).max(32).optional(), progress: unit.optional(),
  easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'bounce']).optional(),
});
export type MotionKeyframe = z.infer<typeof keyframe>;

// Check cardinality before recursively validating untrusted arrays.
function bounded<T extends z.ZodType>(item: T, max: number) {
  return z.custom<unknown[]>(v => Array.isArray(v) && v.length <= max).pipe(z.array(item));
}
const element = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional(),
  type: z.enum(['rect', 'circle', 'ellipse', 'line', 'path', 'text', 'polygon']),
  x: coordinate.default(0), y: coordinate.default(0), ...transform,
  width: size.optional(), height: size.optional(), r: size.optional(), rx: size.optional(), ry: size.optional(),
  x2: coordinate.optional(), y2: coordinate.optional(), d: z.string().max(8192).optional(), points: z.string().max(8192).optional(),
  text: z.string().max(2048).regex(/^[\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]*$/u).optional(),
  fill: paint.optional(), stroke: paint.optional(), strokeWidth: z.number().min(0).max(512).optional(),
  fontSize: z.number().min(1).max(1024).optional(), fontWeight: z.number().int().min(1).max(1000).optional(),
  fontFamily: z.string().regex(/^[\p{L}\p{N} _,-]{1,100}$/u).optional(),
  textAnchor: z.enum(['start', 'middle', 'end']).optional(), keyframes: bounded(keyframe, 120).optional(),
});
export type MotionElement = z.infer<typeof element> & { id: string };
export type MotionScene = { width: number; height: number; background: string; elements: MotionElement[] };
const schema = z.strictObject({
  width: dimension.default(1920), height: dimension.default(1080), background: background.default('transparent'),
  elements: bounded(element, 128).default([]),
});

// Keep Google's decoding grammar small. The compiler below checks bounds and geometry.
export const motionGenerationSchema = z.strictObject({
  width: z.number(), height: z.number(), background: z.string(),
  elements: z.array(z.strictObject({
    id: z.string(), type: element.shape.type, x: z.number(), y: z.number(),
    ...Object.fromEntries(['width','height','r','rx','ry','x2','y2','opacity','rotation','strokeWidth','fontSize','fontWeight'].map(k => [k, z.number().optional()])),
    ...Object.fromEntries(['d','points','text','fill','stroke'].map(k => [k, z.string().optional()])),
    fontFamily: z.string().transform(value => element.shape.fontFamily.safeParse(value.replace(/["']/g, '').trim()).data ?? 'sans-serif').optional(),
    textAnchor: element.shape.textAnchor,
    keyframes: z.array(z.strictObject({
      time: z.number(), x: z.number().optional(), y: z.number().optional(), rotation: z.number().optional(),
      opacity: z.number().optional(), scale: z.number().optional(), progress: z.number().optional(), easing: keyframe.shape.easing,
    })).optional(),
  })),
});

// AI may emit separate tracks. Validate every key before merging simultaneous properties.
export function parseGeneratedMotionScene(raw: unknown) {
  const scene = schema.parse(raw);
  for (const element of scene.elements) {
    if (!element.keyframes) continue;
    // Closed shapes and text cannot reveal strokes; use a fade if no opacity track exists.
    if (!['path', 'line', 'polygon'].includes(element.type)) {
      const hasOpacity = element.keyframes.some(k => k.opacity !== undefined);
      for (const key of element.keyframes) {
        if (key.progress === undefined) continue;
        if (!hasOpacity) key.opacity = key.progress * (element.opacity ?? 1);
        delete key.progress;
      }
    }
    const frames = new Map<number, MotionKeyframe>();
    for (const frame of element.keyframes) {
      frames.set(frame.time, { ...frames.get(frame.time), ...frame });
    }
    element.keyframes = [...frames.values()].sort((a, b) => a.time - b.time);
  }
  return parseMotionScene(scene);
}

function compile(raw: unknown) {
  const scene = schema.parse(raw);
  const ids = new Set<string>();
  const lengths: number[] = [];
  let chars = 0, frames = 0;
  const elements = scene.elements.map((e, i) => {
    const id = e.id ?? `element-${i + 1}`;
    if (ids.has(id)) throw new Error(`Duplicate motion element id: ${id}`);
    ids.add(id);
    chars += (e.text?.length ?? 0) + (e.d?.length ?? 0) + (e.points?.length ?? 0);
    frames += e.keyframes?.length ?? 0;
    if (chars > 65536 || frames > 2048) throw new Error('Motion scene exceeds complexity limit');
    let last = -1, draw = false;
    for (const frame of e.keyframes ?? []) {
      if (frame.time <= last) throw new Error(`Keyframe times must increase for ${id}`);
      last = frame.time;
      if (frame.progress !== undefined) draw = true;
    }
    if (draw && !['path', 'polygon', 'line'].includes(e.type)) throw new Error('Progress requires a path, polygon or line');
    if ((e.type === 'rect' && (e.width === undefined || e.height === undefined)) ||
        (e.type === 'circle' && e.r === undefined) || (e.type === 'ellipse' && (e.rx === undefined || e.ry === undefined)) ||
        (e.type === 'line' && (e.x2 === undefined || e.y2 === undefined)) || (e.type === 'text' && e.text === undefined)) {
      throw new Error(`Missing ${e.type} geometry or text for ${id}`);
    }
    lengths.push(e.type === 'path' ? pathLength(e.d ?? '', draw) : e.type === 'polygon' ? polygonLength(e.points ?? '')
      : e.type === 'line' ? Math.hypot(e.x2! - e.x, e.y2! - e.y) : 0);
    return { ...e, id };
  });
  return { scene: { ...scene, elements }, lengths };
}

export function parseMotionScene(raw: unknown): MotionScene {
  return compile(raw).scene;
}

function ease(t: number, easing: MotionKeyframe['easing']) {
  if (easing === 'ease-in') return t * t;
  if (easing === 'ease-out') return t * (2 - t);
  if (easing === 'ease-in-out') return t * t * (3 - 2 * t);
  if (easing !== 'bounce') return t;
  const u = t * 2.75;
  if (u < 1) return u * u;
  if (u < 2) return (u - 1.5) ** 2 + 0.75;
  if (u < 2.5) return (u - 2.25) ** 2 + 0.9375;
  return (u - 2.625) ** 2 + 0.984375;
}

// Sparse properties animate independently, using the destination keyframe's easing.
function sample(e: MotionElement, time: number, key: 'x' | 'y' | 'rotation' | 'scale' | 'opacity' | 'progress', initial: number) {
  let start = 0, value = initial;
  for (const frame of e.keyframes ?? []) {
    const end = frame[key];
    if (end === undefined) continue;
    if (frame.time > time) return value + (end - value) * ease((time - start) / (frame.time - start), frame.easing);
    start = frame.time; value = end;
  }
  return value;
}

function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function layerState(e: MotionElement, time: number, length: number) {
  const x = sample(e, time, 'x', e.x), y = sample(e, time, 'y', e.y);
  const angle = sample(e, time, 'rotation', e.rotation ?? 0), scale = sample(e, time, 'scale', 1);
  const opacity = sample(e, time, 'opacity', e.opacity ?? 1);
  const draw = e.keyframes?.some(k => k.progress !== undefined);
  const progress = draw ? sample(e, time, 'progress', 0) : 1;
  const outline = e.type === 'line' || e.type === 'path' || draw;
  const fill = e.fill ?? (outline ? 'none' : '#000000');
  const stroke = e.stroke ?? (outline && (e.fill === undefined || draw) ? '#000000' : 'none');
  const transform = `translate(${x} ${y}) rotate(${angle}) scale(${scale})`;
  const dash = progress > 0 && progress < 1 && length > 0 ? `${length * progress} ${length}` : null;
  return { transform, opacity, fill, stroke: progress === 0 ? 'none' : stroke, dash };
}

// Compile path geometry once and sample only moving layers for browser frame sources.
export function motionSampler(raw: MotionScene) {
  const { scene, lengths } = compile(raw);
  const animated = scene.elements.flatMap((e, i) => e.keyframes?.length ? [i] : []);
  return { scene, animated, at: (time: number) => animated.map(i => {
    const { transform, opacity, stroke, dash } = layerState(scene.elements[i], time, lengths[i]);
    return [transform, opacity, stroke, dash];
  }) };
}

function render(e: MotionElement, time: number, length: number) {
  const { transform, opacity, fill, stroke, dash } = layerState(e, time, length);
  let attrs = `id="${e.id}" transform="${transform}" opacity="${opacity}"`;
  attrs += ` fill="${fill}" stroke="${stroke}" stroke-width="${e.strokeWidth ?? 1}"`;
  if (dash) attrs += ` stroke-dasharray="${dash}"`;
  switch (e.type) {
    case 'rect': return `<rect ${attrs} width="${e.width}" height="${e.height}" rx="${e.rx ?? e.ry ?? 0}" ry="${e.ry ?? e.rx ?? 0}"/>`;
    case 'circle': return `<circle ${attrs} r="${e.r}"/>`;
    case 'ellipse': return `<ellipse ${attrs} rx="${e.rx}" ry="${e.ry}"/>`;
    case 'line': return `<line ${attrs} x2="${e.x2! - e.x}" y2="${e.y2! - e.y}"/>`;
    case 'path': return `<path ${attrs} d="${e.d}"/>`;
    case 'polygon': return `<polygon ${attrs} points="${e.points}"/>`;
    case 'text': return `<text ${attrs} font-size="${e.fontSize ?? 32}" font-family="${e.fontFamily ?? 'sans-serif'}" font-weight="${e.fontWeight ?? 400}" text-anchor="${e.textAnchor ?? 'start'}">${escapeText(e.text!)}</text>`;
  }
}

export function motionSvg(scene: MotionScene, time: number): string {
  // Types don't protect callers passing mutated scenes or persisted JSON.
  seconds.parse(time);
  const { scene: { width, height, background, elements }, lengths } = compile(scene);
  const base = background === 'transparent' ? '' : `<rect width="100%" height="100%" fill="${background}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${base}${elements.map((e, i) => render(e, time, lengths[i])).join('')}</svg>`;
}
