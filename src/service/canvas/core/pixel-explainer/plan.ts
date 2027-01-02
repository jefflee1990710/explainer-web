// Settings, plan and saved build state of the 8-bit Explainer card.

import { z } from 'zod';
import type { CanvasNodeData } from '@/model/canvas';
import { cleanNarration, estimateSpeechSec, narrationTooLong, type PixelLanguage } from './timing';

export const PIXEL_SCENES = { 20: 1, 45: 2, 60: 3, 90: 4 } as const;
export type PixelDuration = keyof typeof PIXEL_SCENES;
export const SHOTS_PER_SCENE = 4;

export const PIXEL_VOICES: Record<PixelLanguage, readonly string[]> = {
  en: ['bella', 'brian'], yue: ['cathy', 'alan'], 'zh-TW': ['una', 'yu'], 'zh-CN': ['una', 'yu'],
  ja: ['bella', 'brian'], ko: ['bella', 'brian'],
};

const language = z.enum(['en', 'yue', 'zh-TW', 'zh-CN', 'ja', 'ko']);
export const pixelBriefSchema = z.object({
  topic: z.string().trim().min(1).max(3000),
  duration: z.union([z.literal(20), z.literal(45), z.literal(60), z.literal(90)]),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']),
  language,
}).strict();
export type PixelBrief = z.infer<typeof pixelBriefSchema>;

export const pixelSettingsSchema = pixelBriefSchema.extend({
  voice: z.string(),
  quality: z.enum(['480p', '1080p']),
  captions: z.boolean(),
  music: z.boolean(),
});
export type PixelSettings = z.infer<typeof pixelSettingsSchema>;

const LOCALE_LANGUAGE: Record<string, PixelLanguage> = { 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN', ja: 'ja', ko: 'ko' };

// Falls back per field so one bad saved value cannot reset the card.
export function readPixelSettings(data: CanvasNodeData, locale = 'en'): PixelSettings {
  const p = data.toolParams ?? {};
  const pick = <K extends keyof PixelSettings>(key: K, value: PixelSettings[K]): PixelSettings[K] =>
    (pixelSettingsSchema.shape[key].safeParse(p[key]).data as PixelSettings[K] | undefined) ?? value;
  const lang = pick('language', LOCALE_LANGUAGE[locale] ?? 'en');
  const voices = PIXEL_VOICES[lang];
  return {
    topic: data.prompt?.trim() ?? '',
    duration: pick('duration', 20), aspectRatio: pick('aspectRatio', '9:16'), language: lang,
    voice: voices.includes(String(p.voice)) ? String(p.voice) : voices[0]!,
    quality: pick('quality', '480p'), captions: pick('captions', true), music: pick('music', true),
  };
}

export const pixelBrief = ({ topic, duration, aspectRatio, language }: PixelBrief): PixelBrief =>
  ({ topic, duration, aspectRatio, language });

// Gemini supplies prose only; code owns models, templates and graph wiring.
const prose = (limit: number) => z.string().transform(s => s.replace(/[\p{Cc}<>`{}]/gu, ' ').replace(/@image\d*/gi, '').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(limit));
const note = (limit: number) => z.string().max(limit).catch('').default('');
const notes = (limit: number, count: number) => z.array(z.string().max(limit)).catch([]).default([]).transform(list => list.filter(s => s.trim()).slice(0, count));

export const NARRATION_LIMIT = 300;
export const VISUAL_LIMIT = 600;

const shotSchema = z.object({
  narration: prose(NARRATION_LIMIT).refine(s => /[\p{L}\p{N}]/u.test(cleanNarration(s))),
  visual: prose(VISUAL_LIMIT),
});
const sceneSchema = z.object({
  title: prose(120),
  format: z.enum(['story', 'acting', 'product', 'take']).catch('story'),
  join: z.enum(['chain', 'continue', 'fresh']).catch('fresh'),
  context: prose(600),
  start: prose(1200),
  end: prose(1200),
  sound: prose(500),
  checks: notes(200, 4),
  shots: z.array(shotSchema).length(SHOTS_PER_SCENE),
});

export const pixelPlanSchema = z.object({
  title: prose(120),
  logline: prose(400),
  turn: note(300),
  altHooks: notes(NARRATION_LIMIT, 2),
  verify: notes(300, 6),
  staged: note(400),
  safety: note(400),
  characters: z.array(z.object({ name: prose(40), look: prose(600), anchor: prose(200) })).min(1).max(2),
  place: z.object({ name: prose(60), layout: prose(900), light: prose(400), palette: prose(300) }),
  object: z.object({ name: prose(60), look: prose(600) }),
  music: prose(300),
  scenes: z.array(sceneSchema).min(1).max(4),
}).superRefine((plan, ctx) => {
  const names = plan.characters.map(c => c.name.toLowerCase());
  if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', path: ['characters'], message: 'Duplicate character name' });
});
export type PixelPlan = z.infer<typeof pixelPlanSchema>;
export type PixelScene = PixelPlan['scenes'][number];

export const pixelIdeasSchema = z.object({
  ideas: z.array(z.object({ title: prose(120), idea: prose(300), turn: prose(300) })).min(3).transform(list => list.slice(0, 5)),
});
export type PixelIdea = z.infer<typeof pixelIdeasSchema>['ideas'][number];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Latin names match whole words; CJK names have no word boundaries.
const namePattern = (name: string) => `${/^\w/.test(name) ? '(?<![A-Za-z0-9])' : ''}${escape(name)}${/\w$/.test(name) ? '(?![A-Za-z0-9])' : ''}`;
export const mentions = (text: string, name: string) => new RegExp(namePattern(name), 'iu').test(text);

export function replaceNames(text: string, tags: [string, string][]): string {
  const sorted = [...tags].sort((a, b) => b[0].length - a[0].length);
  if (!sorted.length) return text;
  const map = new Map(sorted.map(([name, tag]) => [name.toLowerCase(), tag]));
  return text.replace(new RegExp(sorted.map(([name]) => namePattern(name)).join('|'), 'giu'), m => map.get(m.toLowerCase()) ?? m);
}

export const sceneNarration = (scene: PixelScene) => scene.shots.map(s => cleanNarration(s.narration)).join('\n');
export const sceneEstimate = (scene: PixelScene, lang: PixelLanguage) => estimateSpeechSec(sceneNarration(scene), lang);

// Normalizes a fresh plan: fixes joins and keeps every character visible in a frame.
export function acceptPixelPlan(raw: unknown, brief: PixelBrief): PixelPlan {
  const plan = pixelPlanSchema.parse(raw);
  if (plan.scenes.length !== PIXEL_SCENES[brief.duration]) throw new Error('Wrong scene count');
  const target = brief.duration / plan.scenes.length;
  plan.scenes.forEach((scene, i) => {
    const estimate = sceneEstimate(scene, brief.language);
    if (narrationTooLong(estimate) || estimate > target * 1.6 || estimate < target * 0.4) throw new Error('Narration length off target');
    if (i === 0) scene.join = 'fresh';
    if (scene.join === 'chain') scene.start = plan.scenes[i - 1]!.end;
  });
  plan.scenes.forEach((scene, i) => {
    const body = scene.shots.map(s => s.visual).join(' ');
    for (const { name } of plan.characters) {
      const used = plan.characters.length === 1 || mentions(body, name);
      if (!used || mentions(scene.start, name) || mentions(scene.end, name)) continue;
      // Kling only sees the two frames, so an unseen character would drift.
      scene.end = `${scene.end} ${name} is also visible in frame, face clearly shown.`;
      const next = plan.scenes[i + 1];
      if (next?.join === 'chain') next.start = scene.end;
    }
  });
  return plan;
}

const buildSchema = z.object({
  owner: z.string(), prefix: z.string().regex(/^px-[a-z0-9-]{4,20}$/),
  origin: z.object({ x: z.number(), y: z.number() }),
  sigs: z.record(z.string(), z.string()),
  video: z.boolean(),
});
export type PixelBuild = z.infer<typeof buildSchema>;

// Edits in progress may be empty, so the draft is shape-checked loosely and validated before building.
const draftSchema = z.object({ brief: pixelBriefSchema, plan: z.looseObject({ scenes: z.array(z.looseObject({ shots: z.array(z.looseObject({ narration: z.string(), visual: z.string() })) })) }), build: z.unknown().optional() });
export type PixelDraft = { brief: PixelBrief; plan: PixelPlan; build?: PixelBuild };

export function readPixelDraft(id: string, data: CanvasNodeData): PixelDraft | undefined {
  const draft = draftSchema.safeParse(data.toolParams?.pixel).data;
  if (!draft) return;
  const plan = draft.plan as unknown as PixelPlan;
  // Validate everything except the editable shot text.
  const probe = pixelPlanSchema.safeParse({ ...plan, scenes: plan.scenes.map(s => ({ ...s, shots: s.shots.map(() => ({ narration: 'x', visual: 'x' })) })) }).data;
  if (!probe) return;
  probe.scenes.forEach((scene, i) => { scene.shots = plan.scenes[i]!.shots.map(({ narration, visual }) => ({ narration, visual })); });
  const build = buildSchema.safeParse(draft.build).data;
  // A copied card keeps the plan but never the original's children.
  return { brief: draft.brief, plan: probe, ...(build?.owner === id ? { build } : {}) };
}

export const needsReplan = (draft: PixelDraft, settings: PixelSettings) =>
  JSON.stringify(pixelBrief(draft.brief)) !== JSON.stringify(pixelBrief(settings));
