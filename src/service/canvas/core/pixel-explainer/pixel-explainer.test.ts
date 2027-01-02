import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasNodeSchema, type CanvasEdge, type CanvasNode } from '@/model/canvas';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { computeExecutionWaves, resolveNodeInputs } from '../graph';
import { nodeRestrictionIssues } from '../model-restrictions';
import { validateScdlGraph } from '../scdl/validate';
import { readSequence, sequenceIssues, sequenceTotalSec } from '../sequence';
import { isOutputStale } from '../stale-outputs';
import { childId, pixelStep, syncPixelGraph } from './graph';
import { acceptPixelPlan, needsReplan, readPixelDraft, readPixelSettings, replaceNames, type PixelDraft } from './plan';
import { finish, LINE, sampleBuild, sampleDraft, samplePlan } from './plan.fixture';
import { videoPrompt } from './prompts';
import { cleanNarration, lineStarts, narrationCues, sceneCuts } from './timing';

type Graph = { nodes: CanvasNode[]; edges: CanvasEdge[] };
const settings = readPixelSettings({ prompt: 'How clocks work' });
const id = (key: string) => childId(sampleBuild.prefix, key);
const step = (g: Graph, d: PixelDraft, s = settings, rerun?: string) => pixelStep(g, d, s, d.build ?? sampleBuild, STATIC_CANVAS_MODELS, false, rerun)!;
const keys = (ids: string[]) => ids.map(i => i.replace('px-test-', '')).sort();

// Runs whatever the card offers next, wave by wave.
function run(g: Graph, d: PixelDraft, voiceSec?: number) {
  const next = step(g, d);
  const order = computeExecutionWaves(next.sync.nodes, next.sync.edges).flat().filter(i => next.quote.ids.includes(i));
  return { g: { nodes: finish(next.sync.nodes, order, voiceSec), edges: next.sync.edges }, d: { ...d, build: next.sync.build } };
}
const edit = (d: PixelDraft, scene: number, shot: number, patch: Partial<{ narration: string; visual: string }>): PixelDraft => {
  const copy = structuredClone(d);
  Object.assign(copy.plan.scenes[scene]!.shots[shot]!, patch);
  return copy;
};

test('every length and ratio builds a valid, priced graph', () => {
  for (const duration of [20, 45, 60, 90] as const) for (const ratio of ['9:16', '16:9', '1:1'] as const) {
    const draft = sampleDraft(duration, ratio);
    const first = step({ nodes: [], edges: [] }, draft);
    assert.equal(first.stage, 'preview');
    assert.equal(first.sync.build.video, false);
    assert.ok(!first.quote.unavailable && first.quote.usd > 0 && first.video.usd > first.quote.usd);
    const preview = run({ nodes: [], edges: [] }, draft);
    const second = step(preview.g, preview.d);
    assert.equal(second.stage, 'video');
    assert.equal(second.blocked, false);
    validateScdlGraph({ nodes: second.sync.nodes, edges: second.sync.edges, groups: [] }, STATIC_CANVAS_MODELS);
    const done = run(preview.g, preview.d);
    for (const node of done.g.nodes) {
      canvasNodeSchema.parse(node);
      assert.deepEqual(nodeRestrictionIssues(node, done.g.edges, findCanvasModel(node.data.modelId!)!, STATIC_CANVAS_MODELS), [], node.id);
      assert.ok(resolveNodeInputs(node.id, done.g.nodes, done.g.edges).ok, node.id);
    }
    const seq = readSequence(done.g.nodes.find(n => n.id === id('final'))!.data.toolParams);
    const durations = Object.fromEntries([...seq.tracks.video, ...seq.tracks.audio].map(i => [i.ref, 30]));
    assert.deepEqual(sequenceIssues(seq, durations), []);
    assert.equal(sequenceTotalSec(seq, durations), 20 * draft.plan.scenes.length);
    assert.equal(seq.tracks.captions?.look, 'arcade');
    assert.deepEqual(step(done.g, done.d).quote.ids, []);
  }
});

test('edits regenerate only the affected children', () => {
  let s = run({ nodes: [], edges: [] }, sampleDraft(45));
  s = run(s.g, s.d);
  assert.deepEqual(keys(step(s.g, edit(s.d, 1, 1, { visual: 'Close shot. Mira nods.' })).quote.ids), ['s2-board']);
  const spoken = edit(s.d, 1, 1, { narration: `${LINE} Then he smiles.` });
  assert.deepEqual(keys(step(s.g, spoken).quote.ids), ['s2-voice']);
  const again = run(s.g, spoken, 23);
  const next = step(again.g, again.d);
  assert.deepEqual(keys(next.quote.ids), ['final', 's2-video']);
  assert.equal(next.sync.nodes.find(n => n.id === id('s2-video'))!.data.durationSeconds, 24);
  // Captions only touch the free Sequence; a redraw stays inside its own branch.
  assert.deepEqual(keys(step(s.g, s.d, { ...settings, captions: false }).quote.ids), ['final']);
  assert.deepEqual(keys(step(s.g, s.d, settings, id('s1-board')).quote.ids), ['s1-board']);
  assert.deepEqual(keys(step(s.g, s.d, settings, id('s1-end')).quote.ids), ['s1-end', 's2-end']);
});

test('manual child edits survive and a regenerated source outdates its consumers', () => {
  let s = run({ nodes: [], edges: [] }, sampleDraft());
  s = run(s.g, s.d);
  const nodes = finish(s.g.nodes, [id('s1-video')]).map(n => n.id === id('c1') ? { ...n, data: { ...n.data, prompt: 'mine' } } : n);
  const next = step({ ...s.g, nodes }, s.d);
  assert.equal(next.sync.nodes.find(n => n.id === id('c1'))!.data.prompt, 'mine');
  assert.deepEqual(keys(next.quote.ids), ['final']);
  assert.ok(isOutputStale(next.sync.nodes.find(n => n.id === id('final'))!.data));
});

test('video waits for usable measured narration', () => {
  const long = run({ nodes: [], edges: [] }, sampleDraft(), 50);
  assert.ok(step(long.g, long.d).blocked && step(long.g, long.d).tooLong);
  const s = run({ nodes: [], edges: [] }, sampleDraft());
  const bare = { ...s.g, nodes: s.g.nodes.map(n => ({ ...n, data: { ...n.data, outputMeta: undefined } })) };
  assert.ok(step(bare, s.d).unmeasured);
  assert.equal(syncPixelGraph(s.g, edit(s.d, 0, 0, { narration: ' ' }), settings, sampleBuild, { zh: false }), undefined);
});

test('plans are normalized and copies drop the build', () => {
  const { brief, plan } = sampleDraft(45);
  assert.equal(plan.scenes[1]!.start, plan.scenes[0]!.end);
  assert.throws(() => acceptPixelPlan(samplePlan(1), brief));
  const raw = samplePlan(2);
  raw.scenes[0]!.shots.forEach(s => { s.narration = 'Too short.'; });
  assert.throws(() => acceptPixelPlan(raw, brief));
  const unseen = samplePlan(2);
  Object.assign(unseen.scenes[0]!, { start: 'Wide shot of Mira.', end: 'Close shot of Mira.' });
  assert.match(acceptPixelPlan(unseen, brief).scenes[1]!.start, /Vance is also visible/);
  const data = { toolParams: { pixel: { brief, plan, build: sampleBuild } } };
  assert.ok(readPixelDraft('card', data)!.build);
  assert.equal(readPixelDraft('copy', data)!.build, undefined);
  assert.ok(readPixelDraft('card', { toolParams: { pixel: edit({ brief, plan }, 0, 0, { visual: '' }) } }));
  assert.equal(readPixelDraft('card', { toolParams: { pixel: { brief, plan: { scenes: [] } } } }), undefined);
  assert.ok(needsReplan({ brief, plan }, settings));
  assert.equal(readPixelSettings({ toolParams: { language: 'yue', voice: 'bella' } }).voice, 'cathy');
  assert.equal(replaceNames('Ann and Anna', [['Ann', '@image1']]), '@image1 and Anna');
  assert.match(videoPrompt(plan, plan.scenes[0]!, [0, 5, 10, 15, 20], '9:16'), /SHOT 4 \(0:15-0:20\)/);
});

test('captions and cuts follow the spoken timing', () => {
  const script = 'Clock stops now.\nWhy is that?';
  const characters = [...script];
  const alignment = { characters, character_start_times_seconds: characters.map((_, i) => i < 17 ? i * 0.1 : 6 + i * 0.1),
    character_end_times_seconds: characters.map((_, i) => (i < 17 ? i * 0.1 : 6 + i * 0.1) + 0.1) };
  const cues = narrationCues(script, alignment, 10);
  assert.deepEqual(cues.map(c => c.text), ['Clock stops now', 'Why is that?']);
  assert.deepEqual(lineStarts(script.split('\n'), cues, 10), [0, 7.7]);
  assert.deepEqual(sceneCuts(19, [0, 0.5, 18, 18.5]), [0, 2, 15, 17, 20]);
  assert.deepEqual(narrationCues('旋轉軸就會將鎖針...向上撬起', undefined, 5).map(c => c.text), ['旋轉軸就會將鎖針...', '向上撬起']);
  assert.equal(cleanNarration('Note: gears  slip'), 'Note, gears slip');
});
