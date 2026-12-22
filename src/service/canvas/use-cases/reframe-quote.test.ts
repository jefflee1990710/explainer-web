import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import type { CanvasProject, CanvasJob } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '../catalog/model-catalog';
import { commitCanvasSubmission } from '../execution/jobs/submission';
import { depthRuntime } from '../execution/depth-estimation';
import { preset } from '@/app/app/canvas/nodes/reframe-camera';
import { reframeService, type ReframeQuote } from './reframe-quote';

const base = 'https://test.public.blob.vercel-storage.com/canvas/uploads/u/';
async function fixture() {
  const position = { x: 0, y: 0 };
  const project = { _id: new ObjectId(), nodes: [
    { id: 'n', type: 'model', position, data: { modelId: 'scro:depth-reframe', resolution: '2k', outputUrl: 'old', toolParams: { imageModelId: 'openrouter:bytedance-seed/seedream-5-5' } } },
    ...['photo', 'depth'].map(id => ({ id, type: 'media', position, data: { mediaKind: 'image', mediaUrl: `${base}${id}.png` } })),
  ], edges: ['originalImage','depthMap'].map((targetHandle,i) => ({ id: targetHandle, source: i ? 'depth' : 'photo', sourceHandle: 'output', target: 'n', targetHandle })) } as CanvasProject;
  const png = await sharp(Buffer.from([0,255,0,255]), { raw: { width: 2, height: 2, channels: 1 } }).png().toBuffer();
  const state = { now: Date.now(), photo: png, view: png, debits: 0, jobs: new Map<string, CanvasJob>(), quotes: new Map<string, ReframeQuote>() };
  let tail = Promise.resolve();
  const service = reframeService({
    now: () => new Date(state.now), getCatalog: async () => [...STATIC_CANVAS_MODELS], hasOpenRouterKey: () => true,
    findCanvasProject: async (id, user) => project._id.equals(id) && user === 'u' ? project : null,
    findCanvasJobById: async id => state.jobs.get(id.toHexString()) ?? null,
    enqueueCanvasNodeWorkerTask: () => {}, depth: { ...depthRuntime(), request: async url => new Response(new Uint8Array(String(url).endsWith('photo.png') ? state.photo : String(url).endsWith('view.png') ? state.view : png)) },
    persistCanvasSubmission: async job => {
      const key = job._id.toHexString();
      const result = tail.then(() => commitCanvasSubmission(job, work => work({
        findJob: async () => state.jobs.get(key) ?? null, claim: async () => true, checkBudget: async () => {},
        debit: async () => { state.debits++; }, insert: async row => { state.jobs.set(key, row); },
      })));
      tail = result.then(() => {});
      return result;
    },
  }, { upload: async path => ({ url: `https://test.public.blob.vercel-storage.com/${path}`, uploadedAt: new Date(state.now), contentType: 'image/png' }), save: async q => { state.quotes.set(q._id.toHexString(), q); }, read: async id => state.quotes.get(id.toHexString()) ?? null });
  const { fingerprint } = await import('../execution/reframe-snapshot');
  const { reframeEditorVersion } = await import('../core/depth-reframe');
  const input = { canvasId: project._id.toHexString(), nodeId: 'n', snapshotUrl: base + 'view.png', camera: preset('High Angle'),
    originalVersion: fingerprint(png), depthVersion: fingerprint(png),
    editorVersion: await reframeEditorVersion(project.nodes[0].data, {
      originalImage: base+'photo.png', depthMap: base+'depth.png', refImages: [], videos: [],
    }) };
  return { project, input, service, state };
}

test('snapshot before charge: reject wrong owner, encoding, camera, stale source bytes, changed settings, expired quote; cancellation saves nothing', async () => {
  const { project, state, input, service } = await fixture();
  const before = JSON.stringify(project);
  await assert.rejects(service.quote('u', { ...input, snapshotUrl: base.replace('/u/', '/other/') + 'view.png' }));
  await assert.rejects(service.quote('u', { ...input, camera: { ...input.camera, roll: 90 } }));
  await assert.rejects(service.quote('u', { ...input, snapshotUrl: base + 'photo.png' }));
  await assert.rejects(service.quote('u', { ...input, snapshotUrl: base.replace('test.public','foreign.public') + 'view.png' }));
  project.nodes[1].data.mediaKind = 'video';
  await assert.rejects(service.quote('u',input));
  project.nodes[1].data.mediaKind = 'image';
  const original = state.view;
  state.view = await sharp(original).jpeg().toBuffer();
  await assert.rejects(service.quote('u', input));
  state.view = original;
  const { quoteId } = await service.quote('u', input);
  assert.equal(JSON.stringify(project), before);
  await assert.rejects(service.confirm('other', quoteId));
  state.photo = await sharp(original).negate().png().toBuffer();
  await assert.rejects(service.confirm('u', quoteId));
  state.photo = original;
  project.nodes[0].data.resolution = '1k';
  await assert.rejects(service.confirm('u', quoteId));
  project.nodes[0].data.resolution = '2k';
  state.now += 3600_000;
  await assert.rejects(service.confirm('u', quoteId));
  assert.equal(state.debits, 0);
  assert.equal(JSON.stringify(project), before);
});

test('reject changes made during snapshot upload, before the first quote', async () => {
  const { project, state, input, service } = await fixture();
  await assert.rejects(service.quote('u', { ...input, originalVersion: '' }));
  await assert.rejects(service.quote('u', { ...input, depthVersion: '' }));
  const data = project.nodes[0].data;
  for (const change of [{ prompt: 'another scene' }, { resolution: '1k' as const },
    { toolParams: { ...data.toolParams, camera: preset('Low Angle') } },
    { toolParams: { imageModelId: 'openrouter:bytedance-seed/seedream-5-0-pro' } }]) {
    project.nodes[0].data = { ...data, ...change };
    await assert.rejects(service.quote('u', input), /Scene changed/);
  }
  assert.equal(state.quotes.size, 0);
  assert.equal(state.debits, 0);
});

test('concurrent and replayed confirmations use one paid job with both references billed', async () => {
  const { state, input, service } = await fixture();
  const { quoteId, costUsd } = await service.quote('u', input);
  assert.equal(costUsd, 0.0918);
  const confirm = () => service.confirm('u', quoteId);
  const [a,b] = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(a,b);
  assert.deepEqual(await confirm(),a);
  assert.deepEqual([state.debits,state.jobs.size], [1,1]);
  assert.deepEqual(state.jobs.get(a.jobId)?.inputSnapshot?.refImages, [input.snapshotUrl, base + 'photo.png']);
});
