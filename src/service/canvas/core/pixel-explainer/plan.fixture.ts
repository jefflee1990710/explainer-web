// Sample 8-bit plan for tests.
import type { CanvasNode } from '@/model/canvas';
import { acceptPixelPlan, PIXEL_SCENES, type PixelBrief, type PixelBuild, type PixelDraft } from './plan';
import { narrationCues } from './timing';

const JOINS = ['fresh', 'chain', 'continue', 'fresh'];
export const LINE = 'The old clockmaker opens the brass case and finds one tiny worn gear.';

export function samplePlan(scenes = 1) {
  return {
    title: 'The lost clock', logline: 'A clockmaker hunts a fault.', turn: 'The gear was worn.',
    altHooks: ['Why would anyone throw a perfect clock into the cold grey sea today?'], verify: ['Escapement rate'], staged: '', safety: '',
    characters: [{ name: 'Vance', look: 'Lean man in a green apron.', anchor: 'red scarf' }, { name: 'Mira', look: 'Tall woman in a blue coat.', anchor: 'gold hat' }],
    place: { name: 'Workshop', layout: 'Bench on the right.', light: 'Warm lamp.', palette: 'Brown and gold.' },
    object: { name: 'brass clock', look: 'Round brass clock.' }, music: 'Curious and steady',
    scenes: Array.from({ length: scenes }, (_, i) => ({
      title: `Part ${i + 1}`, format: 'story', join: JOINS[i], context: 'A repair.', sound: 'Ticking.', checks: ['Vance stays left'],
      start: 'Wide shot. Vance on the left, Mira on the right.', end: `Close shot. Vance and Mira smile at the brass clock ${i}.`,
      shots: Array.from({ length: 4 }, (_, k) => ({ narration: LINE, visual: `Medium shot. Vance turns the brass clock in beat ${k}.` })),
    })),
  };
}

export function sampleDraft(duration: PixelBrief['duration'] = 20, aspectRatio: PixelBrief['aspectRatio'] = '9:16'): PixelDraft {
  const brief: PixelBrief = { topic: 'How clocks work', duration, aspectRatio, language: 'en' };
  return { brief, plan: acceptPixelPlan(samplePlan(PIXEL_SCENES[duration]), brief) };
}

export const sampleBuild: PixelBuild = { owner: 'card', prefix: 'px-test', origin: { x: 0, y: 0 }, sigs: {}, video: false };

let clock = 0x6a000000;
// Marks nodes finished in the given order, one second apart.
export function finish(nodes: CanvasNode[], ids: string[], voiceSec = 19): CanvasNode[] {
  const done = new Map<string, CanvasNode>();
  for (const id of ids) {
    const node = nodes.find(n => n.id === id)!;
    const job = `${(clock++).toString(16)}0000000000000000`, url = `https://x.public.blob.vercel-storage.com/${job}`;
    const voice = node.data.modelId === 'scro:tts';
    const data = { ...node.data };
    delete data.staleOutputUrl;
    done.set(id, { ...node, data: { ...data, status: 'completed', lastJobId: job, outputUrl: url, lastError: undefined,
      outputKind: voice || id.endsWith('music') ? 'audio' : /video|final/.test(id) ? 'video' : 'image',
      ...(voice ? { outputMeta: { url, durationSec: voiceSec, hasAudio: true, captionTimings: narrationCues(data.prompt!, undefined, voiceSec) } } : {}) } });
  }
  return nodes.map(n => done.get(n.id) ?? n);
}
