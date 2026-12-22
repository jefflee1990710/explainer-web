import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import type { CanvasProject, CanvasJob, CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '../catalog/model-catalog';
import { commitCanvasSubmission, reframeStaleFields } from '../execution/jobs/submission';
import { checkReframeReferences, fingerprint, inspectReframe } from '../execution/reframe-snapshot';
import { CANVAS_MAX_UPLOAD_BYTES } from '../core/media-upload-rules';
import { depthRuntime } from '../execution/depth-estimation';
import { preset } from '@/app/app/canvas/nodes/reframe-camera';
import { reframeService, type ReframeQuote } from './reframe-quote';

const base = 'https://test.public.blob.vercel-storage.com/canvas/uploads/u/';
async function fixture(width = 2, height = 2, imageModelId = 'openrouter:bytedance-seed/seedream-5-5') {
  const position = { x: 0, y: 0 };
  const project = { _id: new ObjectId(), nodes: [
    { id: 'n', type: 'model', position, data: { modelId: 'scro:depth-reframe', resolution: '2k', outputUrl: 'old', toolParams: { imageModelId } } },
    ...['photo', 'depth'].map(id => ({ id, type: 'media', position, data: { mediaKind: 'image', mediaUrl: `${base}${id}.png` } })),
  ], edges: ['originalImage','depthMap'].map((targetHandle,i) => ({ id: targetHandle, source: i ? 'depth' : 'photo', sourceHandle: 'output', target: 'n', targetHandle })) } as CanvasProject;
  const pixels = Buffer.alloc(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = i % 2 ? 255 : 0;
  const png = await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
  const state = { now: Date.now(), photo: png, view: png, debits: 0, jobs: new Map<string, CanvasJob>(), quotes: new Map<string, ReframeQuote>() };
  let tail = Promise.resolve();
  const service = reframeService({
    now: () => new Date(state.now), getCatalog: async () => [...STATIC_CANVAS_MODELS], hasOpenRouterKey: () => true, hasGoogleStudioKey: () => true,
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
  const { reframeEditorVersion } = await import('../core/depth-reframe');
  const input = { canvasId: project._id.toHexString(), nodeId: 'n', snapshotUrl: base + 'view.png', camera: preset('High Angle'),
    originalVersion: fingerprint(png), depthVersion: fingerprint(png),
    editorVersion: await reframeEditorVersion(project.nodes[0].data, {
      originalImage: base+'photo.png', depthMap: base+'depth.png', refImages: [], videos: [],
    }) };
  return { project, input, service, state };
}

test('rounded Nano Banana 3 source keeps its full snapshot and freezes one provider ratio in the paid job', async () => {
  const { input, service, state } = await fixture(1376, 768, 'google:gemini-nano-banana-3');
  const original = Buffer.from(state.view);
  const { quoteId } = await service.quote('u', input);
  const { jobId } = await service.confirm('u', quoteId);
  const job = state.jobs.get(jobId)!;
  assert.equal(job.modelId, 'google:gemini-nano-banana-3');
  assert.equal(job.presetId, '16:9');
  assert.equal(job.inputSnapshot.aspectRatio, '16:9');
  assert.equal(job.inputSnapshot.presetId, '16:9');
  assert.equal((job.inputSnapshot.executionNodeData as CanvasNode['data']).aspectRatio, '16:9');
  assert.deepEqual(state.view, original);
  assert.equal(state.debits, 1);
});

test('portrait source freezes 9:16 without changing the 768x1376 snapshot', async () => {
  const { input, service, state } = await fixture(768, 1376, 'google:gemini-nano-banana-3');
  const original = Buffer.from(state.view);
  const { quoteId } = await service.quote('u', input);
  const { jobId } = await service.confirm('u', quoteId);
  assert.equal(state.jobs.get(jobId)?.inputSnapshot.aspectRatio, '9:16');
  assert.deepEqual(state.view, original);
});

test('near-standard ratios never authorize a cropped snapshot or broader source conversion', async () => {
  const { input, state, service } = await fixture(1376, 768, 'google:gemini-nano-banana-3');
  state.view = await sharp(state.view).extract({ left: 0, top: 0, width: 1360, height: 765 }).png().toBuffer();
  await assert.rejects(service.quote('u', input), /Invalid PNG snapshot dimensions/);
  assert.equal(state.debits, 0);
  assert.equal(state.quotes.size, 0);
  const broad = await fixture(1344, 768, 'google:gemini-nano-banana-3');
  await assert.rejects(broad.service.quote('u', broad.input), /No supported aspect ratio/);
  assert.equal(broad.state.debits, 0);
});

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

test('direct Generate persists stale previews before queueing, only for changed camera inputs', async () => {
  const { project, input } = await fixture();
  const cameraSources = { originalImage: base+'photo.png', depthMap: base+'depth.png' };
  const edit = { camera: input.camera, cameraSources };
  for (const [id, source] of [['child','n'], ['leaf','child'], ['busy','n'], ['other','photo']]) {
    project.nodes.push({ ...project.nodes[0], id, data: { outputUrl: id, status: id === 'busy' ? 'running' : 'completed' } });
    project.edges.push({ ...project.edges[0], id, source, target:id });
  }
  assert.deepEqual(reframeStaleFields(project, 'n', edit), {
    'nodes.0.data.staleOutputUrl':'old', 'nodes.3.data.staleOutputUrl':'child', 'nodes.4.data.staleOutputUrl':'leaf',
  });
  Object.assign(project.nodes[0].data.toolParams!, edit);
  assert.deepEqual(reframeStaleFields(project, 'n', edit), {});
});

test('quote and worker accept 8–15 MiB snapshots only and bound both declared and streamed sizes', async () => {
  const { input, state } = await fixture();
  const photo = base+'photo.png', map = base+'depth.png';
  const view = Buffer.alloc(CANVAS_MAX_UPLOAD_BYTES);
  state.view.copy(view);
  let bytes = view, declared = false;
  const runtime = { ...depthRuntime(), request: async (url: string | URL | Request) => {
    const body = url === input.snapshotUrl ? bytes : state.photo;
    return new Response(new Uint8Array(body), { headers: declared ? { 'content-length':String(body.length) } : {} });
  } };
  const inspect = () => inspectReframe(input.snapshotUrl, photo, map, undefined, runtime);
  const versions = [fingerprint(view), input.originalVersion];
  assert.equal((await inspect()).snapshotVersion, versions[0]);
  declared = true;
  await checkReframeReferences([input.snapshotUrl, photo], versions, runtime);
  await assert.rejects(checkReframeReferences([input.snapshotUrl, input.snapshotUrl], [versions[0],versions[0]], runtime));
  bytes = Buffer.alloc(CANVAS_MAX_UPLOAD_BYTES + 1);
  for (declared of [true, false]) await assert.rejects(inspect(), /15 MiB/);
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
