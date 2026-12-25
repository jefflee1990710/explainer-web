import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import { quickRunPlan, poseBackground, backgrounds } from './quick-run';

const position = { x: 0, y: 0 };
const model = (id: string): CanvasNode => ({ id, position, type: 'model', data: { modelId: TEXT_STATIC_MODELS[0].id } });
const media: CanvasNode = { id: 'slot', position, type: 'media', data: { mediaKind: 'image' } };
const wire = (source: string, target: string, targetHandle = 'refImages'): CanvasEdge => ({ id: source + target, source, target, sourceHandle: 'output', targetHandle });

test('video quote includes both hidden writers and the intermediate still in dependency order', () => {
  const nodes = [media, ...['film', 'motion', 'still', 'art'].map(model)];
  const edges = [wire('slot','art'), wire('art','still','prompt'), wire('still','motion'), wire('still','film','startImage'), wire('motion','film','prompt')];
  const plan = quickRunPlan(nodes, edges, TEXT_STATIC_MODELS);
  assert.equal(plan.missing.length, 1);
  assert.deepEqual(plan.outputs.map(n => n.id), ['film','still']);
  assert.deepEqual(plan.quote?.ids, ['art','still','motion','film']);
  assert.equal(plan.quote?.variable, 4);
  assert.equal(quickRunPlan([{...media, data:{mediaUrl:'file'}}, ...nodes.slice(1)],edges,TEXT_STATIC_MODELS).missing.length,0);
});

test('four poses use the wired anchor regardless of copied IDs; custom prompts are not overwritten', () => {
  const prompt = 'Dress {{model}} in image 1, bone-white studio and soft side key. No collage.';
  const anchor = { ...model('copy'), data: { prompt } };
  const edges = ['walk','side','sit'].map(id => wire('copy', id));
  const background = poseBackground(anchor, edges)!;
  assert.equal(background, backgrounds[0]);
  const changed = prompt.replace(background.value, backgrounds[1].value);
  assert.equal(poseBackground({...anchor,data:{prompt:changed}},edges),backgrounds[1]);
  assert.equal(poseBackground(anchor,edges.slice(1)),undefined);
  assert.equal(poseBackground({...anchor,data:{prompt:'custom'}},edges),undefined);
});

test('valid results remain downloadable and show the full regeneration estimate', () => {
  const done = model('done');
  Object.assign(done.data,{status:'completed',outputUrl:'url'});
  const plan = quickRunPlan([done], [], TEXT_STATIC_MODELS);
  assert.equal(plan.regenerate,true);
  assert.deepEqual(plan.quote?.ids,['done']);
  assert.equal(quickRunPlan([done], [wire('done','done')], TEXT_STATIC_MODELS).quote,null);
});
