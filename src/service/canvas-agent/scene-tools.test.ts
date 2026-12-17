import assert from 'node:assert/strict';
import { it } from 'node:test';
import { BSON } from 'mongodb';
import { guidedWriterPrompt } from '@/service/canvas/model-prompt-skill';

it('guides scene writers independently and follows the current target without altering the brief', async () => {
  const { g, create } = setup();
  const scene = await create({ ...jim, videoModelId: 'higgsfield:kling-video/v4.5-preview' });
  assert.equal(scene.error, undefined);
  const writer = g.nodes.find(n => n.id === scene.videoWriterNodeId)!;
  const still = g.nodes.find(n => n.id === scene.imageWriterNodeId)!;
  const target = g.nodes.find(n => n.id === scene.videoNodeId)!;
  const brief = writer.data.prompt!;
  const run = () => guidedWriterPrompt(brief, writer.id, g.nodes, g.edges);
  assert.match(run(), /kling-4-5-preview-prompt-guide[\s\S]*Connected media: startImage/);
  assert.match(guidedWriterPrompt(still.data.prompt!, still.id, g.nodes, g.edges), /seedream-5-5-prompt-guide/);
  assert.equal(guidedWriterPrompt('Translate', writer.id, g.nodes, g.edges), 'Translate');
  target.data.modelId = 'openrouter:alibaba/wan-3.0';
  assert.match(run(), /wan-3-0-prompt-guide/);
  assert.doesNotMatch(run(), /kling-4-5-preview-prompt-guide/);
  target.data.modelId = 'openrouter:alibaba/wan-3.0-prime';
  assert.equal(run(), brief);
  assert.equal(writer.data.prompt, brief);
});
import { editorGraphSchema } from '@/service/canvas/use-cases/graph-edit';
import { matchesCommittedEdit } from './commit-check';
import { graphDelta } from './reconcile';
import { inspectWorkflow } from './workflow-validation';

it('creates Muse Video 2 scenes using reference images instead of fixed first frames', async () => {
  const { g, create } = setup();
  const result = await create({ ...jim, videoModelId: 'openrouter:meta/muse-video-2' });
  assert.equal(result.error, undefined);
  const video = g.nodes.find(n => n.id === result.videoNodeId)!;
  assert.equal(video.data.modelId, 'openrouter:meta/muse-video-2');
  assert.ok(g.edges.some(e => e.target === video.id && e.targetHandle === 'refImages'));
  assert.ok(!g.edges.some(e => e.target === video.id && e.targetHandle === 'startImage'));
});

it('preserves the Jim reel through BSON serialization and limits title changes to the sequence', async () => {
  const {g,create} = setup();
  const title = 'SaaS is Dead!!!!';
  const narration = '原來SaaS已經係過去嘅產物，而家啲人係咁樣做！';
  const scene = await create({...jim, narration, durationSeconds:8, imagePrompt:'Jim, layered paper collage',videoPrompt:'Jim looks up'});
  const reel = SEQUENCE_TOOL_HANDLERS.build_sequence(g,H,{clips:[{source:scene.outputNodeId as string}],aspectRatio:'9:16'});
  const nodeId = reel.nodeId as string;
  const original = structuredClone(g.nodes.filter(n=>n.id!==nodeId));
  for (const sizePct of [6,10]) {
    const edit = SEQUENCE_TOOL_HANDLERS.update_sequence(g,H,{nodeId,layers:[{kind:'text',text:title,startSec:0,endSec:3,position:'center',sizePct}]});
    assert.equal(edit.error,undefined);
    assert.deepEqual(g.nodes.filter(n=>n.id!==nodeId),original);
    assert.deepEqual(inspectWorkflow(g,{finalNodeId:nodeId,title,narration,characterId:'jim',durationSeconds:8,allowDirector:false}).issues,[]);
    const saved = BSON.deserialize(BSON.serialize(editorGraphSchema.parse(g), {ignoreUndefined:false}));
    assert.ok(matchesCommittedEdit(saved as ReturnType<typeof editorGraphSchema.parse>,graphDelta({nodes:[],edges:[],groups:[]},g)));
  }
});
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { sceneTools } from './scene-tools';
import { checkWorkflow } from './workflow-tools';
import { SEQUENCE_TOOL_HANDLERS } from './sequence-tools';
import { CANVAS_AGENT_TOOL_HANDLERS as H } from './tools';
import { CANVAS_AGENT_MAX_ADDED_NODES, createWorkingGraph } from './working-graph';

function setup() {
  let i = 0;
  const g = createWorkingGraph({ nodes: [], edges: [], catalog: STATIC_CANVAS_MODELS,
    assets: [{ id: 'jim', name: 'Jim', source: 'character', mediaKind: 'image', url: 'https://example.com/jim.png', createdAt: '' }],
    nextId: () => String(++i) });
  const tools = sceneTools(g);
  const options = { toolCallId: 'test', messages: [], context: {} };
  return { g,
    create: async (input: Parameters<NonNullable<typeof tools.create_scene.execute>>[0]) =>
      await tools.create_scene.execute!(input, options) as Record<string, unknown>,
    duplicate: async (groupId: string) => await tools.duplicate_scene.execute!({ groupId }, options) as Record<string, unknown>,
  };
}

const jim = {
  title: 'Jim', characterId: 'jim', imagePrompt: 'Jim by the harbour', videoPrompt: 'Jim waves',
  imageModelId: 'openrouter:bytedance-seed/seedream-5-5', videoModelId: 'openrouter:bytedance/seedance-2.5',
  narration: '大家好，我係 Jim。', language: 'yue', durationSeconds: 6,
} as const;

it('wires Jim, a starting frame, Cantonese narration and a final mux without a director', async () => {
  const { g, create } = setup();
  const r = await create(jim);
  assert.equal(r.error, undefined);
  assert.equal(g.groups[0].kind, 'custom');
  assert.equal(g.groups[0].color, 'violet');
  assert.deepEqual(g.groups[0].memberIds, g.nodes.map(n => n.id));
  const data = (id: unknown) => g.nodes.find(n => n.id === id)!.data;
  assert.equal(g.nodes.length, 7);
  assert.equal(data(r.voiceNodeId).prompt, jim.narration);
  assert.deepEqual(data(r.voiceNodeId).toolParams, { language: 'yue', characterId: 'jim' });
  assert.notEqual(r.imageWriterNodeId, r.videoWriterNodeId);
  for (const [writer, target] of [[r.imageWriterNodeId, r.imageNodeId], [r.videoWriterNodeId, r.videoNodeId]]) {
    assert.match(data(writer).modelId!, /gemini.*flash/);
    const brief = data(writer).prompt!;
    assert.doesNotMatch(brief, /argolink:/i);
    for (const part of [jim.imagePrompt, jim.videoPrompt, data(target).modelId!.replace(/^argolink:/, ''), '9:16', '6s', 'Output only the final generation prompt']) assert.ok(brief.includes(part), part);
    assert.ok(!brief.includes(jim.narration));
    assert.equal(data(target).prompt, '');
    assert.ok(!data(target).toolParams?.promptEdited);
    assert.ok(g.edges.some(e => e.source === writer && e.target === target && e.targetHandle === 'prompt'));
    assert.ok(g.edges.some(e => e.source === r.characterNodeId && e.target === writer && e.targetHandle === 'refImages'));
  }
  assert.match(data(r.imageWriterNodeId).prompt!, /frozen/);
  const motion = data(r.videoWriterNodeId).prompt!;
  assert.match(motion, /one sentence[\s\S]*timed[\s\S]*0s to 6s[\s\S]*one main action[\s\S]*Look:[\s\S]*Rules:[\s\S]*Avoid:/i);
  assert.doesNotMatch(motion, /JSON, labels, alternatives/);
  assert.doesNotMatch(data(r.imageWriterNodeId).prompt!, /Look:|Rules:|Avoid:/);
  assert.deepEqual(g.edges.filter(e => ![r.imageWriterNodeId, r.videoWriterNodeId].some(id => id === e.source || id === e.target)).map(e => [e.source, e.target, e.targetHandle]), [
    [g.nodes[0].id, r.imageNodeId, 'refImages'], [r.imageNodeId, r.videoNodeId, 'startImage'],
    [r.videoNodeId, r.outputNodeId, 'video'], [r.voiceNodeId, r.outputNodeId, 'refAudio'],
  ]);
  assert.deepEqual(checkWorkflow(g), []);
});

it('wires a portrait and Cantonese speech directly to an audio-driven avatar',async()=>{
  const {g,create} = setup();
  const speech = await create({narration:jim.narration,language:'yue',characterId:'jim'});
  const portrait = H.add_media_node(g,{assetId:'jim'});
  const writer = H.add_model_node(g,{modelId:'google:gemini-3.8-flash',prompt:'Write one shot prompt: gentle nod, fixed framing.'});
  const avatar = H.add_model_node(g,{modelId:'openrouter:heygen/avatar-iv',wires:[
    {sourceId:portrait.nodeId as string,targetPort:'startImage'},
    {sourceId:speech.outputNodeId as string,targetPort:'refAudio'},
    {sourceId:writer.nodeId as string,targetPort:'prompt'},
  ]});
  assert.equal(avatar.error,undefined);
  assert.equal(g.nodes.find(n=>n.id===avatar.nodeId)!.data.durationSeconds,undefined);
  assert.equal(g.edges.filter(e=>e.target===avatar.nodeId).length,3);
  assert.ok(H.update_node(g,{nodeId:avatar.nodeId as string,durationSeconds:5}).error);
  assert.deepEqual(checkWorkflow(g),[]);
});

it('revises narration without invalidating the visual branch',async()=>{
  const {g,create}=setup();
  const scene=await create(jim);
  const visual=()=>g.nodes.filter(n=>n.id!==scene.voiceNodeId && n.id!==scene.muxNodeId);
  const before=structuredClone(visual());
  assert.equal(H.update_node(g,{nodeId:scene.voiceNodeId as string,prompt:'下一幕見！'}).ok,true);
  assert.deepEqual(visual(),before);
});

it('creates a standalone editable image, voice, or unmuxed video', async () => {
  const { g, create } = setup();
  const image = await create({ imagePrompt: 'Sunrise' });
  assert.equal(image.outputNodeId, g.nodes[0].id);
  const voice = await create({ narration: 'Hello', language: 'en' });
  assert.equal(voice.outputNodeId, g.nodes[1].id);
  assert.equal(g.groups.length, 0);
  assert.equal(image.groupId, undefined);
  assert.equal(voice.groupId, undefined);
  const video = await create({ ...jim, mux: false });
  assert.ok(video.voiceNodeId);
  assert.equal(video.outputNodeId, video.videoNodeId);
  assert.equal(g.nodes.length, 8);
  assert.equal(g.nodes[0].data.prompt, 'Sunrise');
  assert.deepEqual(checkWorkflow(g), []);
});

it('uses a compatible text-only fallback and refuses a missing writer atomically', async () => {
  const { g, create } = setup();
  const fallback = g.catalog.find(m => m.category === 'text' && m.available !== false && m.inputs.length === 1)!;
  g.catalog = g.catalog.filter(m => m.category !== 'text');
  assert.match(String((await create(jim)).error), /writer/);
  assert.deepEqual([g.nodes, g.edges, g.ops], [[], [], []]);
  g.catalog = [...g.catalog, fallback];
  const video = await create({ videoPrompt: 'Jim waves', characterId: 'jim' });
  assert.equal(video.error, undefined);
  assert.equal(g.nodes.find(n => n.id === video.videoWriterNodeId)?.data.modelId, fallback.id);
  assert.equal(g.edges.filter(e => e.target === video.videoWriterNodeId).length, 0);
  assert.deepEqual(checkWorkflow(g), []);
});

it('rejects a copied video with an inline override or broken writer', async () => {
  const { g, create, duplicate } = setup();
  const a = await create({ videoPrompt: 'Sunrise' });
  const video = g.nodes.find(n => n.id === a.videoNodeId)!;
  video.data.prompt = 'override';
  assert.ok((await duplicate(a.groupId as string)).error);
  video.data.prompt = '';
  g.edges = [];
  assert.ok((await duplicate(a.groupId as string)).error);
  assert.equal(g.nodes.length, 2);
});

it('duplicates only clean editable inputs and remaps wires, then builds a reel', async () => {
  const { g, create, duplicate } = setup();
  const a = await create(jim);
  const b = await create({ videoPrompt: 'Waves on rocks' });
  const original = g.nodes.find(n => n.id === a.videoWriterNodeId)!;
  Object.assign(original.data, { status: 'completed', outputUrl: 'old', lastJobId: 'job', lastCostUsd: 1, outputMeta: { url: 'old' }, staleOutputUrl: 'old' });
  const reel = SEQUENCE_TOOL_HANDLERS.build_sequence(g, H, { clips: [{ source: a.outputNodeId as string }, { source: b.outputNodeId as string }] });
  assert.equal(reel.error, undefined);
  const c = await duplicate(a.groupId as string);
  assert.equal(c.error, undefined);
  const saved = BSON.deserialize(BSON.serialize(editorGraphSchema.parse(g), {ignoreUndefined:false}));
  assert.ok(matchesCommittedEdit(saved as ReturnType<typeof editorGraphSchema.parse>,graphDelta({nodes:[],edges:[],groups:[]},g)));
  assert.notEqual(c.outputNodeId, a.outputNodeId);
  const copy = g.nodes.find(n => n.id === c.videoWriterNodeId)!;
  assert.equal(copy.data.status, 'idle');
  assert.equal(copy.data.prompt, original.data.prompt);
  assert.notEqual(copy.id, original.id);
  assert.ok(g.edges.some(e => e.source === copy.id && e.target === c.videoNodeId));
  for (const key of ['outputUrl', 'lastJobId', 'lastCostUsd', 'outputMeta', 'staleOutputUrl']) assert.ok(!(key in copy.data));
  assert.equal(original.data.outputUrl, 'old');
  const ids = g.groups.at(-1)!.memberIds;
  assert.equal(g.edges.filter(e => ids.includes(e.source) && ids.includes(e.target)).length, 8);
  assert.deepEqual(checkWorkflow(g), []);
  assert.equal(g.edges.filter(e => e.target === reel.nodeId).length, 2);
});

it('rejects invalid models, missing ports, bad references and exhausted budgets atomically', async () => {
  const { g, create, duplicate } = setup();
  for (const patch of [{ characterId: 'unknown' }, { imageModelId: 'scro:explainer' }, { videoModelId: jim.imageModelId }, { durationSeconds: 999 }]) {
    assert.ok((await create({ ...jim, ...patch })).error);
  }
  assert.ok((await duplicate('missing')).error);
  const catalog = g.catalog;
  g.catalog = catalog.map(m => m.id === jim.videoModelId ? { ...m, inputs: m.inputs.filter(p => p.type !== 'image') } : m);
  assert.ok((await create(jim)).error);
  g.catalog = catalog;
  g.addedNodes = CANVAS_AGENT_MAX_ADDED_NODES - 4;
  assert.ok((await create(jim)).error);
  assert.equal(g.addedNodes, CANVAS_AGENT_MAX_ADDED_NODES - 4);
  assert.deepEqual([g.nodes, g.edges, g.groups, g.ops], [[], [], [], []]);
});
