import { z } from 'zod';
import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import { canvasSequenceSchema, SEQUENCE_MODEL_ID, type CanvasSequence } from '@/model/canvas-sequence';
import { cuesToSrt, type CaptionCue } from './captions';
import { edgeSrc, SEQUENCE_PORTS, syncSequenceWithEdges } from './sequence/document';

export const explainerVideoSchema = z.object({
  topic: z.string().trim().min(1).max(2000),
  style: z.enum(['motion', 'diagram', 'whiteboard', 'isometric', 'product', 'data']),
  duration: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']),
  language: z.enum(['en', 'yue', 'zh-TW', 'zh-CN', 'ja', 'ko']),
  voice: z.string().refine(v => ['bella', 'brian', 'una', 'yu', 'alan', 'cathy'].includes(v), 'Unknown TTS preset').default('bella'),
  speed: z.number().min(0.5).max(2).default(1.2),
  captions: z.enum(['off', 'clean', 'bold', 'active-word']),
}).strict();
export type ExplainerVideoSettings = z.infer<typeof explainerVideoSchema>;

export const explainerStyles = {
  motion: 'Kinetic editorial shapes: stagger entrances, build momentum, morph the subject through scale and position, then settle.',
  diagram: 'Trace a signal through a precise schematic. Reveal connectors progressively, then move a marker along each route.',
  whiteboard: 'Black ink on white paper. Draw outlines stroke by stroke, then add a single colored underline or hand-drawn arrow.',
  isometric: 'Use parallel 30-degree axes, three flat face tones and consistent shadows. Assemble stacked polygon modules in depth order.',
  product: 'Keep one product interface in view. Move a cursor to a control, compress on click and reveal the changed state in place.',
  data: 'Reveal proportional bars from a shared zero baseline with units and one highlighted comparison. Without supplied figures use qualitative comparisons, never invented numbers.',
};

// Whole-second slots keep the native render quotes, narration and hard cuts on the same clock.
const slots = {
  15: [4, 7, 4], 30: [4, 4, 5, 11, 6],
  45: [6, 5, 7, 10, 9, 8], 60: [7, 6, 8, 9, 9, 8, 6, 7],
};
export function explainerBeats({ duration, speed, language }: ExplainerVideoSettings) {
  return slots[duration].map(seconds => ({ seconds, maxUnits: Math.floor((seconds - 0.4) * speed * (language === 'en' ? 2.3 : 4)) }));
}

// Gemini supplies prose, never model settings, graph identifiers, markup or render code.
const prose = (limit: number) => z.string().trim().min(1).max(limit)
  .regex(/^[^<>`{}\p{Cc}]+$/u).refine(s => !/(?:https?:\/\/|javascript:|=>|\b(?:eval|alert|function|import|require)\s*\()/i.test(s))
  .transform(s => s.replace(/\s+/gu, ' '));
const color = z.string().regex(/^#[\da-f]{6}$/i);
export function explainerPlanSchema(settings: ExplainerVideoSettings) {
  const beats = explainerBeats(settings);
  return z.object({
    stage: prose(300), background: color, accent: color,
    scenes: z.array(z.object({ narration: prose(350), visual: prose(750) }).strict()).length(beats.length),
  }).strict().superRefine(({ scenes }, ctx) => {
    scenes.forEach(({ narration }, index) => {
      const units = settings.language === 'en' ? narration.split(/\s+/).length : Array.from(narration.replace(/[\p{P}\s]/gu, '')).length;
      const beat = beats[index];
      if (beat && (units > beat.maxUnits || narration.length > beat.seconds * 32)) {
        ctx.addIssue({ code: 'custom', path: ['scenes', index, 'narration'], message: 'Narration exceeds scene time budget' });
      }
    });
  });
}
export type ExplainerVideoPlan = z.infer<ReturnType<typeof explainerPlanSchema>>;

// Use short estimated cues until recorded word timings exist. Prefer breaks between words.
function sceneCues(text: string, start: number, seconds: number): CaptionCue[] {
  const lines: string[] = [];
  const chars = Array.from(text);
  while (chars.length) {
    const boundary = chars.length > 42 ? chars.slice(0, 43).lastIndexOf(' ') : -1;
    lines.push(chars.splice(0, boundary >= 21 ? boundary + 1 : 42).join('').trim());
  }
  const count = Math.ceil(lines.length / 2);
  return Array.from({ length: count }, (_, i) => ({ start: start + seconds * i / count,
    end: start + seconds * (i + 1) / count, text: lines.slice(i * 2, i * 2 + 2).join('\n') }));
}

export function buildExplainerGraph(settings: ExplainerVideoSettings, plan: ExplainerVideoPlan,
  origin: { x: number; y: number }, prefix: string): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const config = explainerVideoSchema.parse(settings);
  const { style, aspectRatio, captions, language, voice, speed } = config;
  const { scenes, stage, background, accent } = explainerPlanSchema(config).parse(plan);
  const beats = explainerBeats(config);
  const nodes: CanvasNode[] = [], edges: CanvasEdge[] = [];
  const target = `${prefix}-sequence`;
  const cues: CaptionCue[] = [];
  const sequence: CanvasSequence = canvasSequenceSchema.parse({ aspectRatio, resolution: '720p', tracks: {
    captions: captions === 'off' ? undefined : { look: captions === 'bold' ? 'bold' : 'clean', mode: captions === 'active-word' ? 'active-word' : 'static' },
  } });
  function wire(source: string, kind: 'video' | 'audio') {
    const edge = { id: `${source}-edge`, source, sourceHandle: 'output', target, targetHandle: SEQUENCE_PORTS[kind] };
    edges.push(edge);
    return { id: `${source}-clip`, ref: edge.id, src: edgeSrc(edge) };
  }
  let startSec = 0;
  scenes.forEach(({ narration, visual }, i) => {
    const seconds = beats[i]!.seconds;
    const video = `${prefix}-video-${i + 1}`, audio = `${prefix}-voice-${i + 1}`;
    const y = origin.y + i * 760;
    nodes.push({ id: video, type: 'model', position: { x: origin.x, y }, data: {
      status: 'idle', modelId: style === 'motion' || style === 'product' ? 'scro:hyperframes' : 'scro:svg-animation',
      presetId: aspectRatio, aspectRatio, resolution: '720p', durationSeconds: seconds,
      prompt: `Shared stage: ${stage}\nAction: ${visual}\nIllustrate this narration without transcribing it: ${narration}\nUse at most six words in ${language}. Fill 80% of the width. Keep the bottom fifth clear for captions.`,
      toolParams: { motionFps: 30, motionBackground: style === 'whiteboard' ? '#ffffff' : background,
        motionColors: `Accent: ${accent}`, motionStyle: explainerStyles[style] },
    } }, { id: audio, type: 'model', position: { x: origin.x + 480, y }, data: {
      status: 'idle', modelId: 'scro:tts', presetId: 'natural', prompt: narration,
      toolParams: { language: language.startsWith('zh') ? 'zh' : language, voicePreset: voice, ttsSpeed: speed },
    } });
    sequence.tracks.video.push({ ...wire(video, 'video'), inSec: 0, outSec: seconds, muted: true, speed: 1 });
    sequence.tracks.audio.push({ ...wire(audio, 'audio'), startSec, inSec: 0, outSec: seconds,
      gainDb: 0, fadeInSec: 0, fadeOutSec: 0, duck: false, loop: false });
    if (captions !== 'off') cues.push(...sceneCues(narration, startSec, seconds));
    startSec += seconds;
  });
  sequence.captionOverride = cuesToSrt(cues);
  nodes.push({ id: target, type: 'model', position: { x: origin.x + 960, y: origin.y + (scenes.length - 1) * 380 },
    data: { status: 'idle', modelId: SEQUENCE_MODEL_ID, presetId: 'sequence',
      toolParams: { sequence: syncSequenceWithEdges(sequence, target, edges) } } });
  return { nodes, edges };
}
