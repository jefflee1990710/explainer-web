// Expands an 8-bit plan into native canvas nodes and keeps them in sync with later edits.

import type { CanvasAspectRatio, CanvasCaptionCue, CanvasEdge, CanvasNode, CanvasNodeData } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { canvasSequenceSchema, SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
import { HIGGSFIELD_KLING_45_ID } from '@/service/canvas/catalog/higgsfield-models';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { cuesToSrt } from '../captions';
import { isNewerJob } from '../graph/snapshots';
import { currentMediaMeta } from '../media-meta';
import { edgeSrc, SEQUENCE_PORTS, syncSequenceWithEdges } from '../sequence/document';
import { downstreamNodeIds, flowRerunNodeIds, markStaleOutputs } from '../stale-outputs';
import { determineNodeExecutionDecision, isBusyStatus } from '../upstream';
import { pixelPlanSchema, sceneEstimate, sceneNarration, type PixelBuild, type PixelDraft, type PixelPlan, type PixelSettings } from './plan';
import { boardPrompt, characterPrompt, framePrompt, musicPrompt, objectPrompt, placePrompt, videoPrompt } from './prompts';
import { cleanNarration, estimateSpeechSec, lineStarts, narrationCues, narrationTooLong, sceneCuts, VOICE_LEAD } from './timing';

const IMAGE = 'google:gemini-nano-banana-3';
const BOARD = 'argolink:gpt-image-2.6-sunburst';
// Kling effects peak near 0 dB; music sits well under the narration.
const EFFECTS_DB = -14, MUSIC_DB = -18;

export const childId = (prefix: string, key: string) => `${prefix}-${key}`;
export const startKey = (plan: PixelPlan, i: number) => plan.scenes[i]!.join === 'chain' && i > 0 ? `s${i}-end` : `s${i + 1}-start`;

export type SceneTiming = { cuts: number[]; seconds: number; voiceSec: number; measured: boolean; tooLong: boolean; cues: CanvasCaptionCue[] };

function timing(plan: PixelPlan, i: number, draft: PixelDraft, voice?: CanvasNode): SceneTiming {
  const scene = plan.scenes[i]!;
  const lines = scene.shots.map(s => cleanNarration(s.narration));
  // Plan edits mark the voice stale, so any reusable take is current, even one edited on its own card.
  const meta = voice && determineNodeExecutionDecision(voice) === 'reuse' ? currentMediaMeta(voice) : undefined;
  const measured = Boolean(meta?.durationSec);
  const voiceSec = meta?.durationSec || sceneEstimate(scene, draft.brief.language);
  let at = 0;
  const starts = measured ? lineStarts(lines, meta!.captionTimings, voiceSec)
    : lines.map(line => { const s = at; at += estimateSpeechSec(line, draft.brief.language); return s; });
  const cuts = sceneCuts(voiceSec, starts);
  return { cuts, seconds: cuts.at(-1)!, voiceSec, measured, tooLong: narrationTooLong(voiceSec),
    cues: meta?.captionTimings?.length ? meta.captionTimings : narrationCues(lines.join('\n'), undefined, voiceSec) };
}

type Graph = { nodes: CanvasNode[]; edges: CanvasEdge[] };

function buildGraph(draft: PixelDraft, plan: PixelPlan, settings: PixelSettings, build: Pick<PixelBuild, 'prefix' | 'origin' | 'video'>,
  timings: SceneTiming[], zh: boolean): Graph & { preview: string[]; video: string[] } {
  const { aspectRatio: ratio, language } = draft.brief;
  const nodes: CanvasNode[] = [], edges: CanvasEdge[] = [], preview: string[] = [], video: string[] = [];
  const id = (key: string) => childId(build.prefix, key);
  const t = (en: string, cn: string) => zh ? cn : en;
  const add = (stage: string[], key: string, col: number, row: number, data: CanvasNodeData) => {
    stage.push(id(key));
    nodes.push({ id: id(key), type: 'model', position: { x: build.origin.x + col * 460, y: build.origin.y + row * 1000 }, data: { status: 'idle', ...data } });
  };
  const wire = (from: string, to: string, targetHandle: string) => {
    const edge = { id: `${id(from)}--${to}-${targetHandle}`, source: id(from), sourceHandle: 'output', target: id(to), targetHandle };
    edges.push(edge);
    return { id: `${id(from)}-item`, ref: edge.id, src: edgeSrc(edge) };
  };
  const image = (key: string, col: number, row: number, label: string, prompt: string, refs: string[] = [], shape: CanvasAspectRatio = ratio, board = false) => {
    add(preview, key, col, row, { modelId: board ? BOARD : IMAGE, presetId: shape, aspectRatio: shape, resolution: board ? '2k' : '1k', label, prompt });
    for (const ref of refs) wire(ref, key, 'refImages');
  };

  const assets = [...plan.characters.map((_, i) => `c${i + 1}`), 'place', 'object'];
  plan.characters.forEach((c, i) => image(`c${i + 1}`, 0, i, c.name, characterPrompt(plan, i, ratio), [], '16:9'));
  image('place', 0, plan.characters.length, plan.place.name, placePrompt(plan, ratio));
  image('object', 0, plan.characters.length + 1, plan.object.name, objectPrompt(plan, ratio), [], '16:9');

  plan.scenes.forEach((scene, i) => {
    const n = i + 1, name = t(`Scene ${n}`, `第 ${n} 場`);
    image(`s${n}-board`, 1, i, `${name} ${t('storyboard', '分鏡')}`, boardPrompt(plan, scene, ratio), assets, ratio, true);
    if (scene.join !== 'chain' || i === 0) {
      image(`s${n}-start`, 2, i, `${name} ${t('start frame', '首幀')}`, framePrompt(plan, scene, 'start', ratio),
        scene.join === 'continue' && i > 0 ? [...assets, `s${i}-end`] : assets);
    }
    image(`s${n}-end`, 3, i, `${name} ${t('end frame', '尾幀')}`, framePrompt(plan, scene, 'end', ratio), [...assets, startKey(plan, i)]);
    add(preview, `s${n}-voice`, 4, i, { modelId: 'scro:tts', presetId: 'natural', label: `${name} ${t('narration', '旁白')}`, prompt: sceneNarration(scene),
      toolParams: { language: language.startsWith('zh') ? 'zh' : language, voiceSource: 'default', voicePreset: settings.voice, ttsSpeed: 1, ttsTimings: true } });
  });
  if (!build.video) return { nodes, edges, preview, video };

  const clips = [], audio = [], cues: CanvasCaptionCue[] = [];
  let offset = 0;
  for (const [i, scene] of plan.scenes.entries()) {
    const n = i + 1, { cuts, seconds, cues: spoken } = timings[i]!;
    add(video, `s${n}-video`, 5, i, { modelId: HIGGSFIELD_KLING_45_ID, presetId: ratio, aspectRatio: ratio, resolution: settings.quality,
      durationSeconds: seconds, videoPromptMode: 'raw', label: `${t(`Scene ${n}`, `第 ${n} 場`)} · ${seconds}s`,
      prompt: videoPrompt(plan, scene, cuts, ratio), toolParams: { pixelReconcile: true } });
    wire(startKey(plan, i), `s${n}-video`, 'startImage');
    wire(`s${n}-end`, `s${n}-video`, 'endImage');
    clips.push({ ...wire(`s${n}-video`, 'final', SEQUENCE_PORTS.video), outSec: seconds, gainDb: EFFECTS_DB });
    audio.push({ ...wire(`s${n}-voice`, 'final', SEQUENCE_PORTS.audio), startSec: offset + VOICE_LEAD });
    const limit = offset + seconds;
    spoken.forEach((cue, k) => {
      const start = offset + VOICE_LEAD + cue.start, end = offset + VOICE_LEAD + cue.end;
      const next = spoken[k + 1] ? offset + VOICE_LEAD + spoken[k + 1]!.start : limit;
      // Close short gaps so captions do not flicker.
      const held = Math.min(limit, next, next - end < 0.6 ? next : end + 0.3);
      if (held > start) cues.push({ start, end: held, text: cue.text });
    });
    offset += seconds;
  }
  if (settings.music) {
    const short = plan.scenes.length === 1;
    add(video, 'music', 5, plan.scenes.length, { modelId: short ? 'google:lyria-3-clip-preview' : 'google:lyria-3.5', presetId: 'audio',
      label: t('Music', '配樂'), prompt: musicPrompt(plan, short ? 30 : draft.brief.duration + 5) });
    audio.push({ ...wire('music', 'final', SEQUENCE_PORTS.audio), gainDb: MUSIC_DB, loop: true, fadeOutSec: 2 });
  }
  const sequence = canvasSequenceSchema.parse({ aspectRatio: ratio, resolution: '1080p', fps: 30, captionOverride: settings.captions ? cuesToSrt(cues) : '',
    tracks: { video: clips, audio, ...(settings.captions ? { captions: { look: 'arcade', mode: 'static', anchor: { x: 50, y: ratio === '9:16' ? 80 : 88 } } } : {}) } });
  add(video, 'final', 6, 0, { modelId: SEQUENCE_MODEL_ID, presetId: 'sequence', label: plan.title,
    toolParams: { sequence: syncSequenceWithEdges(sequence, id('final'), edges) } });
  return { nodes, edges, preview, video };
}

// FNV-1a over generated inputs, so manual edits on a child survive until its plan input changes.
function inputsOf(node: CanvasNode): CanvasNodeData {
  const inputs = { ...node.data };
  delete inputs.status;
  return inputs;
}

function signature(node: CanvasNode, edges: CanvasEdge[]) {
  const inputs = inputsOf(node);
  delete inputs.label;
  const text = JSON.stringify([inputs, edges.filter(e => e.target === node.id).map(e => e.id)]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

export type PixelSync = Graph & { build: PixelBuild; preview: string[]; video: string[]; timings: SceneTiming[]; children: string[] };

// Returns the whole canvas with this card's children brought up to date. Pure, so the card can quote from it.
export function syncPixelGraph(graph: { nodes: readonly CanvasNode[]; edges: readonly CanvasEdge[] }, draft: PixelDraft, settings: PixelSettings,
  build: PixelBuild, options: { zh: boolean; rerun?: string }): PixelSync | undefined {
  const plan = pixelPlanSchema.safeParse(draft.plan).data;
  if (!plan) return;
  const owned = (id: string) => id.startsWith(`${build.prefix}-`);
  const existing = new Map(graph.nodes.filter(n => owned(n.id)).map(n => [n.id, n]));
  const others = graph.nodes.filter(n => !owned(n.id));
  const foreign = graph.edges.filter(e => !owned(e.target));

  const merge = (desired: Graph, frozen: string[] = []) => {
    const changed: string[] = [], sigs: Record<string, string> = {};
    const nodes = desired.nodes.map(node => {
      sigs[node.id] = signature(node, desired.edges);
      const old = existing.get(node.id);
      if (!old) { if (build.sigs[node.id]) changed.push(node.id); return node; }
      if (frozen.includes(node.id) && build.sigs[node.id]) sigs[node.id] = build.sigs[node.id]!;
      if (build.sigs[node.id] === sigs[node.id]) return old;
      changed.push(node.id);
      return { ...old, data: { ...old.data, ...inputsOf(node) } };
    });
    const kept = new Set(nodes.map(n => n.id));
    const edges = [...foreign.filter(e => !owned(e.source) || kept.has(e.source)), ...desired.edges];
    // A source regenerated elsewhere (for example a finalized draft) outdates its consumers.
    const byId = new Map(nodes.map(n => [n.id, n]));
    for (const e of desired.edges) {
      const from = byId.get(e.source)!.data, to = byId.get(e.target)!.data;
      if (from.status === 'completed' && to.status === 'completed' && isNewerJob(from.lastJobId, to.lastJobId)) changed.push(e.target);
    }
    if (options.rerun) changed.push(options.rerun);
    return { sigs, edges, nodes: markStaleOutputs([...others, ...nodes], edges, changed).nodes };
  };

  // Settle preview staleness first: only current narration may time the video.
  const first = merge(buildGraph(draft, plan, settings, { ...build, video: false }, [], options.zh));
  const timings = plan.scenes.map((_, i) => timing(plan, i, draft, first.nodes.find(n => n.id === childId(build.prefix, `s${i + 1}-voice`))));
  const desired = buildGraph(draft, plan, settings, build, timings, options.zh);
  // Estimates must not overwrite video timing that came from measured narration.
  const merged = merge(desired, timings.every(t => t.measured) ? [] : desired.video);
  return { nodes: merged.nodes, edges: merged.edges, build: { ...build, sigs: merged.sigs }, preview: desired.preview, video: desired.video,
    timings, children: desired.nodes.map(n => n.id) };
}

export type PixelQuote = { ids: string[]; usd: number; unavailable: boolean };

// Same skip rule as the flow runner, priced from the catalog.
export function quotePixelRun(sync: Graph, scope: string[], catalog: readonly CanvasModelSpec[]): PixelQuote {
  const rerun = new Set(flowRerunNodeIds(sync.nodes, sync.edges));
  const wanted = new Set(scope);
  const quote: PixelQuote = { ids: [], usd: 0, unavailable: false };
  for (const node of sync.nodes) {
    if (!wanted.has(node.id) || determineNodeExecutionDecision(node, rerun.has(node.id)) !== 'run') continue;
    quote.ids.push(node.id);
    const spec = catalog.find(s => s.id === node.data.modelId);
    if (!spec || spec.available === false || spec.basePriceUsd === null) { quote.unavailable = true; continue; }
    quote.usd += estimateCanvasModelCostUsd(spec, { ...node.data, referenceImages: sync.edges.filter(e => e.target === node.id && e.targetHandle === 'refImages').length });
  }
  return quote;
}

export type PixelStage = 'preview' | 'video';
// Stands in until the first paid run creates real children.
export const draftBuild = (owner: string): PixelBuild => ({ owner, prefix: 'px-draft', origin: { x: 0, y: 0 }, sigs: {}, video: false });
export type PixelApproval = { stage: PixelStage; count: number; usd: number; rerun?: string };
// Consent covers the stage, step count and price that were on screen.
export const approves = (shown: PixelApproval, step: { stage: PixelStage; quote: PixelQuote }) =>
  shown.stage === step.stage && shown.count === step.quote.ids.length && Math.abs(shown.usd - step.quote.usd) < 1e-6;

// What the card offers next. A rerun regenerates one child and whatever depends on it in that stage.
export function pixelStep(graph: { nodes: readonly CanvasNode[]; edges: readonly CanvasEdge[] }, draft: PixelDraft, settings: PixelSettings,
  build: PixelBuild, catalog: readonly CanvasModelSpec[], zh: boolean, rerun?: string) {
  const sync = syncPixelGraph(graph, draft, settings, build, { zh, rerun });
  if (!sync) return;
  const scope = (ids: string[]) => rerun ? downstreamNodeIds(sync.edges, [rerun]).filter(id => ids.includes(id)) : ids;
  const preview = quotePixelRun(sync, scope(sync.preview), catalog);
  const children = sync.nodes.filter(n => sync.children.includes(n.id));
  const busy = children.some(n => isBusyStatus(n.data.status));
  const full = build.video ? sync : syncPixelGraph(graph, draft, settings, { ...build, video: true }, { zh, rerun })!;
  const video = quotePixelRun(full, scope(full.video), catalog);
  const stage: PixelStage = preview.ids.length || (rerun && sync.preview.includes(rerun)) ? 'preview' : 'video';
  const unmeasured = sync.timings.some(t => !t.measured);
  const tooLong = sync.timings.some(t => t.tooLong);
  return { sync: stage === 'preview' ? sync : full, stage, quote: stage === 'preview' ? preview : video, preview, video, busy,
    // An estimate far over the limit would waste the narration fee.
    timings: sync.timings, blocked: tooLong || (stage === 'video' && unmeasured), unmeasured: stage === 'video' && unmeasured, tooLong };
}
export type PixelStep = NonNullable<ReturnType<typeof pixelStep>>;
