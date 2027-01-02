import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasEdge, CanvasJob, CanvasNode, CanvasNodeData, CanvasProject } from "@/model/canvas";
import { findCanvasModel, STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import {
  type CanvasExecutorDeps,
  CANVAS_ASYNC_JOB_TIMEOUT_MS,
  CANVAS_IMAGE_JOB_TIMEOUT_MS,
  isCanvasJobTimedOut,
  pollCanvasJobs,
  refundCanvasJobOnce,
  dispatchQueuedCanvasJobById,
  submitCanvasNodeJob,
} from "@/service/canvas/execution/executor";
import { STYLE_TRANSFER_PROMPT } from "@/service/canvas/core/style-transfer";
import type { MentalokCreateJobPayload, MentalokJobRecord } from "@/service/mentalok/client";
import type { GenerationSubmitResult } from "@/service/alicloud/generate";

for (const mode of ['raw', 'cinematic', 'director'] as const) {
  it(`dispatches the frozen ${mode} video prompt and refunds failed enhancement`, async () => {
    const h = createHarness({ nodes: [{ id: 'clip', type: 'model', position: { x: 0, y: 0 },
      data: { modelId: 'higgsfield:kling-video/v4.5-preview', prompt: 'A train', videoPromptMode: mode } }] });
    const prompts: unknown[] = [];
    const modes: string[] = [];
    h.deps.hasHiggsfieldKey = () => true;
    h.deps.enhanceVideoPrompt = async input => {
      modes.push(input.mode);
      if (input.mode === 'director') throw new Error('Frame analysis unavailable');
      return `Tracking shot: ${input.prompt}`;
    };
    h.deps.submitHiggsfieldCanvasVideo = async input => {
      prompts.push(input.prompt);
      return { status: 'queued', request_id: 'mock' };
    };
    const queued = await submitCanvasNodeJob({ canvasId: h.project._id.toHexString(), clerkUserId: 'user_1',
      nodeId: 'clip', queueToWorker: true, deferWorker: true }, h.deps);
    assert.ok(queued.ok, JSON.stringify(queued));
    h.project.nodes[0].data.videoPromptMode = 'enhance';
    const job = await dispatchQueuedCanvasJobById(queued.job._id, { ...h.deps, findCanvasJobById: async () => queued.job });
    assert.equal(queued.job.inputSnapshot?.prompt, 'A train');
    assert.deepEqual(modes, mode === 'raw' ? [] : [mode]);
    assert.deepEqual(prompts, mode === 'director' ? [] : [mode === 'raw' ? 'A train' : 'Tracking shot: A train']);
    assert.equal(job?.status, mode === 'director' ? 'failed' : 'running');
    if (mode !== 'director') assert.equal(job?.dispatchPhase, 'accepted');
    assert.equal(h.refundCalls.length, mode === 'director' ? 1 : 0);
  });
}

it('8-bit children keep narration timing and send the reconciled prompt', async () => {
  const position = { x: 0, y: 0 };
  const frame = (id: string): CanvasNode => ({ id, type: 'media', position, data: { mediaKind: 'image', mediaUrl: `https://blob.example/${id}.png` } });
  const outputMeta = { url: 'https://blob.example/a.mp3', durationSec: 3, captionTimings: [{ start: 0, end: 2, text: 'Hi' }] };
  const h = createHarness({
    nodes: [frame('a'), frame('b'),
      { id: 'voice', type: 'model', position, data: { modelId: 'scro:tts', prompt: 'Hi', toolParams: { ttsTimings: true } } },
      { id: 'clip', type: 'model', position, data: { modelId: 'higgsfield:kling-video/v4.5-preview', prompt: 'A train', videoPromptMode: 'raw', toolParams: { pixelReconcile: true } } }],
    edges: [['a', 'startImage'], ['b', 'endImage']].map(([source, targetHandle]) => ({ id: source, source, sourceHandle: 'output', target: 'clip', targetHandle })),
    overrides: { executeScroSyncNode: async () => ({ outputUrl: outputMeta.url, outputKind: 'audio', extraNodePatch: { outputMeta } }) },
  });
  const context = { clerkUserId: 'user_1', canvasId: h.project._id.toHexString() };
  assert.ok((await submitCanvasNodeJob({ ...context, nodeId: 'voice' }, h.deps)).ok);
  assert.deepEqual(h.project.nodes[2].data.outputMeta, outputMeta);
  const sent: unknown[] = [];
  h.deps.hasHiggsfieldKey = () => true;
  h.deps.reconcilePixelPrompt = async input => `${input.prompt} ${input.startImageUrl} ${input.endImageUrl}`;
  h.deps.submitHiggsfieldCanvasVideo = async input => { sent.push(input.prompt); return { status: 'queued', request_id: 'mock' }; };
  const queued = await submitCanvasNodeJob({ ...context, nodeId: 'clip', queueToWorker: true, deferWorker: true }, h.deps);
  assert.ok(queued.ok, JSON.stringify(queued));
  await dispatchQueuedCanvasJobById(queued.job._id, { ...h.deps, findCanvasJobById: async () => queued.job });
  assert.deepEqual(sent, ['A train https://blob.example/a.png https://blob.example/b.png']);
});

it('approved output lock rejects submission before charging and refunds queued dispatch without provider calls', async () => {
  const h = createHarness({nodes:[{id:'clip',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'Tree',outputUrl:'old',outputKind:'image'}}],hasOpenRouterKey:true});
  let calls = 0;
  h.deps.submitOpenRouterImage = async () => { calls++; throw new Error('unexpected provider call'); };
  const input = {canvasId:h.project._id.toHexString(),clerkUserId:'user_1',nodeId:'clip',queueToWorker:true,deferWorker:true};
  h.project.outputLocks = [{nodeId:'clip',version:1}];
  const denied = await submitCanvasNodeJob(input,h.deps);
  assert.equal(denied.ok,false);
  if (!denied.ok) assert.match(denied.error,/已鎖定/);
  assert.equal(h.consumeCalls.length,0);
  h.project.outputLocks = [{nodeId:'other',version:1}];
  const queued = await submitCanvasNodeJob(input,h.deps);
  assert.ok(queued.ok,JSON.stringify(queued));
  h.project.outputLocks.push({nodeId:'clip',version:1});
  const failed = await dispatchQueuedCanvasJobById(queued.job._id,{...h.deps,findCanvasJobById:async()=>queued.job});
  assert.equal(failed?.status,'failed');
  assert.equal(calls,0);
  assert.equal(h.refundCalls.length,1);
  assert.equal(h.project.nodes[0].data.outputUrl,'old');
});

for (const { assets, failure, rounded } of [
  { assets: [] as string[], rounded: true }, { assets: [] }, { assets: ['person'] }, { assets: ['coat'] },
  { assets: ['coat','person'] }, { assets: ['coat','person'], failure: true },
]) it(`reframe confirmed snapshot through worker: ${assets.join('+') || 'empty scene'}, failure=${!!failure}, rounded=${!!rounded}`, async () => {
  const { executeCanvasNodeTask } = await import('./worker-runner');
  const { reframeService } = await import('../use-cases/reframe-quote');
  const { preset } = await import('@/app/app/canvas/nodes/reframe-camera');
  const sharp = (await import('sharp')).default;
  const width = rounded ? 1376 : 4, height = rounded ? 768 : 3;
  const pixels = Buffer.alloc(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = i % 2 ? 255 : 0;
  const png = await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
  const base = 'https://test.public.blob.vercel-storage.com/canvas/uploads/user_1/';
  const position = { x: 0, y: 0 };
  const h = createHarness({ nodes: [
    { id: 'n', type: 'model', position, data: { modelId: 'scro:depth-reframe', outputUrl: 'old', resolution: '2k', toolParams: { imageModelId: rounded ? 'google:gemini-nano-banana-3' : 'google:gemini-nano-banana-2.1', snapshotUrl: base+'forged.png' } } },
    ...['photo','depth',...assets].map(id => ({ id, type: 'media' as const, position, data: { mediaKind: 'image' as const, mediaUrl: base+id+'.png', toolParams: id === 'coat' ? { outfitPart: 'top' } : {} } })),
  ], edges: ['photo','depth',...assets].map((source,i) => ({ id:source, source, sourceHandle:'output', target:'n', targetHandle:['originalImage','depthMap','refImages','refImages'][i] })) });
  const { fingerprint } = await import('./reframe-snapshot');
  const { reframeEditorVersion } = await import('../core/depth-reframe');
  const input = { canvasId:h.project._id.toHexString(), nodeId:'n', snapshotUrl:base+'view.png', camera:preset('High Angle'),
    originalVersion:fingerprint(png), depthVersion:fingerprint(png),
    editorVersion:await reframeEditorVersion(h.project.nodes[0].data, {
      originalImage:base+'photo.png', depthMap:base+'depth.png', refImages:assets.map(id => base+id+'.png'),
      reframeRefRoles:assets.length ? assets.map(id => id === 'coat' ? 'outfit' : 'character') : undefined, videos:[],
    }) };
  assert.equal((await submitCanvasNodeJob({ ...input, clerkUserId:'user_1' },h.deps)).ok,false);
  let saved: import('../use-cases/reframe-quote').ReframeQuote | null = null;
  h.deps.findCanvasJobById = async id => h.jobs.get(id.toHexString()) ?? null;
  h.deps.enqueueCanvasNodeWorkerTask = () => {};
  h.deps.depth = { key:'', nearWhite:null, request:async () => new Response(new Uint8Array(png)), persist:async () => { throw Error(); } };
  const service = reframeService(h.deps, { upload:async () => ({ url:input.snapshotUrl, uploadedAt:h.deps.now(), contentType:'image/png' }), save:async q => { saved=q; }, read:async () => saved });
  const quote = await service.quote('user_1',input);
  assert.equal(h.consumeCalls.length,0);
  const { jobId } = await service.confirm('user_1',quote.quoteId);
  h.project.nodes[0].data.prompt = 'new prompt';
  const calls: Parameters<CanvasExecutorDeps['submitGoogleStudioImage']>[0][] = [];
  h.deps.submitGoogleStudioImage = async input => {
    calls.push(input);
    if (failure) throw Error('failed');
    return { request_id:'ok',status:'completed',images:[{ url:'data:image/png;base64,Z29vZ2xl' }] };
  };
  const worker = () => executeCanvasNodeTask(new ObjectId(jobId), {
    findCanvasJob: h.deps.findCanvasJobById, dispatchQueuedJob: id => dispatchQueuedCanvasJobById(id,h.deps),
  });
  assert.equal((await worker()).outcome, failure ? 'failed' : 'completed');
  await worker();
  const job = h.jobs.get(jobId);
  assert.equal(calls.length,1);
  assert.equal(calls[0].aspectRatio, rounded ? '16:9' : '4:3');
  assert.equal(job?.inputSnapshot?.aspectRatio, calls[0].aspectRatio);
  assert.deepEqual(calls[0].referenceImageUrls,['view','photo',...assets.toReversed()].map(x=>base+x+'.png'));
  if (assets.includes('person')) assert.match(calls[0].prompt,/圖 3.*人物/);
  else assert.match(calls[0].prompt,/沿用原圖既有人物身份/);
  if (assets.includes('coat')) assert.match(calls[0].prompt,new RegExp(`圖 ${assets.length+2}.*服裝.*配飾`));
  if (!assets.length) assert.doesNotMatch(calls[0].prompt,/圖\s*[34]/);
  assert.match(calls[0].prompt,/無人場景不得加人/);
  assert.equal(calls[0].prompt,job?.inputSnapshot?.prompt);
  assert.equal(job?.status,failure?'failed':'completed');
  assert.equal(h.refundCalls.length,failure?1:0);
  assert.equal(h.project.nodes[0].data.outputUrl,failure?'old':job?.outputUrl);
});

function depthHarness(modelId = 'scro:depth-estimation') {
  const position = { x: 0, y: 0 };
  const original = 'https://test.public.blob.vercel-storage.com/photo.png';
  const h = createHarness({ nodes: [
    { id: 'photo', type: 'media', position, data: { mediaKind: 'image', mediaUrl: original } },
    { id: 'map', type: 'model', position, data: { modelId, outputUrl: 'old' } },
  ], edges: [{ id: 'wire', source: 'photo', sourceHandle: 'output', target: 'map', targetHandle: 'originalImage' }] });
  h.deps.findCanvasJobById = async id => h.jobs.get(id.toHexString()) ?? null;
  const input = { canvasId: h.project._id.toHexString(), clerkUserId: 'user_1', nodeId: 'map', queueToWorker: true, deferWorker: true };
  return { ...h, input, original };
}

it('normals reject unknown depth polarity before reading inputs, debiting or queueing', async () => {
  const h = depthHarness('scro:normal-estimation');
  let calls = 0;
  h.deps.depth = { key: 'test', nearWhite: null, request: async () => { calls++; throw Error(); }, persist: async () => { calls++; throw Error(); } };
  const result = await submitCanvasNodeJob(h.input, h.deps);
  assert.ok(!result.ok);
  assert.equal(result.code, 'PROVIDER_UNAVAILABLE');
  assert.deepEqual([calls, h.consumeCalls.length, h.jobs.size], [0, 0, 0]);
});

it('normal validates credentials and bytes before charging, then refunds a changed source before fal submission', async () => {
  const h = depthHarness('scro:normal-estimation');
  const sharp = (await import('sharp')).default;
  let bytes = Buffer.from('not an image');
  let reads = 0;
  h.deps.depth = { key: '', nearWhite: true, request: async url => {
    assert.equal(url, h.original);
    reads++;
    return new Response(new Uint8Array(bytes));
  }, persist: async () => { throw Error('Unexpected upload'); } };
  assert.equal((await submitCanvasNodeJob(h.input, h.deps)).ok, false);
  assert.equal(reads, 0);
  h.deps.depth.key = 'test';
  assert.equal((await submitCanvasNodeJob(h.input, h.deps)).ok, false);
  assert.equal(h.consumeCalls.length, 0);
  const source = sharp({ create: { width: 39, height: 27, channels: 3, background: 'red' } });
  bytes = Buffer.from(await source.clone().withMetadata({ orientation: 6 }).jpeg().toBuffer());
  const result = await submitCanvasNodeJob(h.input, h.deps);
  assert.ok(result.ok);
  assert.deepEqual([result.job.inputSnapshot.width, result.job.inputSnapshot.height], [27, 39]);
  bytes = Buffer.from(await source.clone().negate().withMetadata({ orientation: 6 }).jpeg().toBuffer());
  await dispatchQueuedCanvasJobById(result.job._id, h.deps);
  assert.equal(h.refundCalls.length, 1);
  assert.equal(h.refundCalls[0].costUsd, 0.018);
});

it('normal bills one fixed depth fee even for a multi-megapixel input', async () => {
  const h = depthHarness('scro:normal-estimation');
  const sharp = (await import('sharp')).default;
  const png = await sharp({create:{width:1920,height:1080,channels:3,background:'#8080ff'}}).png().toBuffer();
  h.deps.depth = {key:'test',nearWhite:true,request:async url => {
    assert.equal(url,h.original);
    return new Response(new Uint8Array(png));
  },persist:async()=>{throw Error('No provider upload during quote');}};
  const result = await submitCanvasNodeJob(h.input,h.deps);
  assert.ok(result.ok);
  assert.equal(result.job.chargedUsd,0.018);
  assert.deepEqual(h.consumeCalls.map(c => c.costUsd), [0.018]);
  assert.equal(result.job.inputSnapshot.normalEndpoint,'fal-ai/image-preprocessors/depth-anything/v2');
  assert.deepEqual([result.job.inputSnapshot.width,result.job.inputSnapshot.height],[1920,1080]);
});

it('depth rejects missing credentials or unknown polarity before debit', async () => {
  const h = depthHarness();
  let calls = 0;
  for (const config of [{ key: '', nearWhite: true }, { key: 'test', nearWhite: null }]) {
    h.deps.depth = { ...config, request: async () => { calls++; throw Error(); }, persist: async () => { throw Error(); } };
    assert.equal((await submitCanvasNodeJob(h.input, h.deps)).ok, false);
  }
  assert.deepEqual([calls, h.consumeCalls.length, h.jobs.size], [0, 0, 0]);
});

it('depth rejects invalid prices before debit even with a configured key', async () => {
  const h = depthHarness();
  let calls = 0;
  h.deps.depth = { key: 'test', nearWhite: true, request: async () => { calls++; throw Error(); }, persist: async () => { throw Error(); } };
  for (const price of [null, 0, NaN, Infinity]) {
    h.deps.getCatalog = async () => STATIC_CANVAS_MODELS.map(s => s.id === 'scro:depth-estimation' ? { ...s, available: true, runtimeStatus: undefined, basePriceUsd: price } : s);
    assert.equal((await submitCanvasNodeJob(h.input, h.deps)).ok, false);
  }
  assert.deepEqual([calls, h.consumeCalls.length, h.jobs.size], [0, 0, 0]);
});

for (const normal of [false, true]) for (const failure of [false, true]) it(`${normal ? 'normal' : 'depth'} worker freezes source, persists receipt and ${failure ? 'refunds terminal failure once' : 'retries Blob and publishes provenance'}`, async () => {
  const h = depthHarness(normal ? 'scro:normal-estimation' : 'scro:depth-estimation');
  const sharp = (await import('sharp')).default;
  const png = await sharp(Buffer.from([0, 255]), { raw: { width: 2, height: 1, channels: 1 } }).png().toBuffer();
  const base = 'https://test.public.blob.vercel-storage.com/';
  const map = png;
  let submits = 0, polls = 0, uploads = 0;
  h.deps.depth = { key: 'test', nearWhite: true, request: async (url, init) => {
    assert.equal(init?.redirect, 'error');
    if (url === h.original || url === 'https://v3.fal.media/map.png') {
      assert.equal(new Headers(init?.headers).has('authorization'), false);
      return new Response(new Uint8Array(url === h.original ? png : map));
    }
    assert.ok(String(url).startsWith('https://queue.fal.run/fal-ai/image-preprocessors/'));
    assert.equal(new Headers(init?.headers).get('authorization'), 'Key test');
    if (init?.method === 'POST') {
      submits++;
      assert.equal(url, 'https://queue.fal.run/fal-ai/image-preprocessors/depth-anything/v2');
      assert.deepEqual(JSON.parse(String(init.body)), { image_url: base + 'source.png' });
      return Response.json({ request_id: 'abc' });
    }
    if (String(url).endsWith('/requests/abc/status')) return Response.json({ status: ++polls === 1 ? 'IN_QUEUE' : failure ? 'FAILED' : 'COMPLETED' });
    assert.ok(String(url).endsWith('/requests/abc'));
    return Response.json({ image: { url: 'https://v3.fal.media/map.png' } });
  }, persist: async (bytes, path) => {
    assert.equal((await sharp(bytes).metadata()).format, 'png');
    if (path.endsWith('-source.png')) return base + 'source.png';
    if (normal) {
      const [r,g,b] = await sharp(bytes).raw().toBuffer();
      assert.ok(r < 128 && g === 128 && b > 128);
    }
    if (++uploads === 1) throw Error('temporary');
    return base + 'depth.png';
  } };
  h.project.nodes[0].data.mediaUrl = 'https://example.com/input';
  assert.equal((await submitCanvasNodeJob(h.input, h.deps)).ok, false);
  assert.equal(h.consumeCalls.length, 0);
  h.project.nodes[0].data.mediaUrl = h.original;
  const result = await submitCanvasNodeJob(h.input, h.deps);
  assert.ok(result.ok, JSON.stringify(result));
  const id = result.job._id;
  assert.equal(result.job.chargedUsd, 0.018);
  if (normal) assert.equal(result.job.inputSnapshot.normalEndpoint, 'fal-ai/image-preprocessors/depth-anything/v2');
  assert.equal(result.job.inputSnapshot?.originalImage, h.original);
  const version = result.job.inputSnapshot?.derivedFrom;
  assert.ok(version);
  h.project.nodes[0].data.mediaUrl = base + 'other.png';
  await dispatchQueuedCanvasJobById(id, h.deps);
  assert.equal((await dispatchQueuedCanvasJobById(id, h.deps))?.externalJobId, 'abc');
  const poll = async () => (await pollCanvasJobs({ ...h.input, jobIds: [id.toHexString()] }, h.deps)).jobs[0];
  assert.equal((await poll()).status, 'running');
  if (failure) {
    assert.equal((await poll()).status, 'failed');
    await poll();
    assert.equal(h.refundCalls.length, 1);
    assert.equal(h.project.nodes[1].data.outputUrl, 'old');
  } else {
    h.deps.now = () => new Date(result.job.createdAt.getTime() + CANVAS_ASYNC_JOB_TIMEOUT_MS + 1);
    assert.equal((await poll()).status, 'running');
    const done = await poll();
    assert.equal(done.status, 'completed');
    assert.equal(done.outputUrl, base + 'depth.png');
    assert.equal(done.outputNodePatch?.outputMeta?.derivedFrom, version);
    assert.deepEqual(h.project.nodes[1].data.outputMeta, done.outputNodePatch?.outputMeta);
    const { restoreGenerationNodes } = await import('../history/generation');
    assert.equal(restoreGenerationNodes(h.project, 'map', done), null);
    h.project.nodes[0].data.mediaUrl = h.original;
    delete h.project.nodes[1].data.outputMeta;
    const restored = restoreGenerationNodes(h.project, 'map', done);
    assert.equal(restored?.[1].data.outputMeta?.derivedFrom, version);
    const { applyCompletedJobOutputs } = await import('../core/graph');
    delete h.project.nodes[1].data.outputUrl;
    assert.equal(applyCompletedJobOutputs(h.project.nodes, [done])[1].data.outputMeta?.derivedFrom, version);
    assert.equal(h.refundCalls.length, 0);
  }
  assert.deepEqual([submits, h.consumeCalls.length], [1, 1]);
});

type InMemoryHarness = {
  deps: CanvasExecutorDeps;
  project: CanvasProject;
  jobs: Map<string, CanvasJob>;
  wallet: { creditUsd: number };
  refundCalls: Array<{ clerkUserId: string; costUsd: number; spendEventKey?: string }>;
  consumeCalls: Array<{ clerkUserId: string; costUsd: number }>;
  persistedCalls: Array<{ url: string; pathname: string }>;
  mentalokPayloads: MentalokCreateJobPayload[];
};

function createHarness(options: {
  nodes: CanvasNode[];
  edges?: CanvasEdge[];
  initialCreditUsd?: number;
  hasMentalokKey?: boolean;
  hasOpenRouterKey?: boolean;
  overrides?: Partial<CanvasExecutorDeps>;
}): InMemoryHarness {
  const now = new Date("2026-11-20T00:00:00.000Z");
  const project: CanvasProject = {
    _id: new ObjectId(),
    clerkUserId: "user_1",
    title: "Test Canvas",
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: options.nodes.map((node) => ({ ...node, data: { ...node.data } })),
    edges: (options.edges ?? []).map((edge) => ({ ...edge })),
    createdAt: now,
    updatedAt: now,
  };

  const jobs = new Map<string, CanvasJob>();
  const wallet = { creditUsd: options.initialCreditUsd ?? 10 };
  const refundCalls: Array<{ clerkUserId: string; costUsd: number; spendEventKey?: string }> = [];
  const consumeCalls: Array<{ clerkUserId: string; costUsd: number }> = [];
  const persistedCalls: Array<{ url: string; pathname: string }> = [];
  const mentalokPayloads: MentalokCreateJobPayload[] = [];
  let spendSeq = 0;

  const baseDeps: CanvasExecutorDeps = {
    ownsCanvasResource: async () => false,
    findCanvasFrameProject: async () => null,
    claimCanvasDispatch: async () => true,
    settleCanvasTextCharge: async () => 'mock:text',
    persistCanvasSubmission: async (job) => {
      if (jobs.has(job._id.toHexString())) return true;
      if (job.chargedUsd > 0) await baseDeps.consumeCreditUsd(job.clerkUserId, job.chargedUsd);
      await baseDeps.insertCanvasJob(job);
      await baseDeps.updateCanvasNodeState({canvasId:job.canvasId,clerkUserId:job.clerkUserId,nodeId:job.nodeId,patch:{status:'queued',lastJobId:job._id.toHexString(),lastCostUsd:job.chargedUsd},updatedAt:job.updatedAt});
      return true;
    },
    claimCanvasNode: async () => true,
    releaseCanvasNodeClaim: async () => {},
    findTrustedJobProject: async () => project,
    findCanvasProject: async (canvasId, clerkUserId) => {
      if (project._id.equals(canvasId) && project.clerkUserId === clerkUserId) {
        return {
          ...project,
          nodes: project.nodes.map((n) => ({ ...n, data: { ...n.data } })),
          edges: project.edges.map((e) => ({ ...e })),
        };
      }
      return null;
    },
    updateCanvasNodeState: async ({ canvasId, clerkUserId, nodeId, patch, thumbnailUrl, updatedAt }) => {
      if (!project._id.equals(canvasId) || project.clerkUserId !== clerkUserId) return;
      const target = project.nodes.find((node) => node.id === nodeId);
      if (target) {
        const nextData: CanvasNodeData = { ...target.data };
        for (const [key, value] of Object.entries(patch) as Array<[keyof CanvasNodeData, unknown]>) {
          if (value === undefined) {
            delete nextData[key];
          } else {
            (nextData as Record<string, unknown>)[key] = value;
          }
        }
        target.data = nextData;
      }
      if (thumbnailUrl) {
        project.thumbnailUrl = thumbnailUrl;
      }
      project.updatedAt = updatedAt;
    },
    insertCanvasJob: async (job) => {
      jobs.set(job._id.toHexString(), { ...job });
    },
    updateCanvasJob: async (jobId, clerkUserId, update) => {
      const existing = jobs.get(jobId.toHexString());
      if (!existing || existing.clerkUserId !== clerkUserId) return;
      const next = { ...existing, ...(update.$set ?? {}) };
      if (update.$unset) {
        for (const key of Object.keys(update.$unset) as Array<keyof CanvasJob>) {
          delete next[key];
        }
      }
      jobs.set(jobId.toHexString(), next);
    },
    findCanvasJobsByIds: async (canvasId, clerkUserId, jobIds) => {
      const found: CanvasJob[] = [];
      for (const id of jobIds) {
        const job = jobs.get(id.toHexString());
        if (job && job.canvasId.equals(canvasId) && job.clerkUserId === clerkUserId) {
          found.push({ ...job });
        }
      }
      return found;
    },
    findCompletedJobOutputs: async (canvasId, clerkUserId, nodeIds) => {
      const wanted = new Set(nodeIds);
      return [...jobs.values()].filter(
        (job) =>
          job.canvasId.equals(canvasId) &&
          job.clerkUserId === clerkUserId &&
          wanted.has(job.nodeId) &&
          job.status === "completed" &&
          Boolean(job.outputUrl?.trim()),
      );
    },
    claimCanvasJobRefund: async (jobId, clerkUserId, refundedAt) => {
      const existing = jobs.get(jobId.toHexString());
      if (!existing || existing.clerkUserId !== clerkUserId || existing.refundedAt) {
        return null;
      }
      const updated: CanvasJob = { ...existing, refundedAt, updatedAt: refundedAt };
      jobs.set(jobId.toHexString(), updated);
      return { ...updated };
    },
    getCatalog: async () => STATIC_CANVAS_MODELS.map((m) => ({ ...m })),
    hasMentalokKey: () => options.hasMentalokKey ?? true,
    hasOpenRouterKey: () => options.hasOpenRouterKey ?? true,
    hasMinimaxKey: () => true,
    hasGoogleStudioKey: () => true,
    hasArgolinkKey: () => true,
    consumeCreditUsd: async (clerkUserId, costUsd) => {
      consumeCalls.push({ clerkUserId, costUsd });
      if (wallet.creditUsd < costUsd) {
        throw new Error("USD Credit 餘額不足，無法扣款");
      }
      wallet.creditUsd = Number((wallet.creditUsd - costUsd).toFixed(4));
      spendSeq += 1;
      return `spend:${clerkUserId}:${spendSeq}`;
    },
    refundCreditUsd: async (clerkUserId, costUsd, spendEventKey) => {
      refundCalls.push({ clerkUserId, costUsd, spendEventKey });
      wallet.creditUsd = Number((wallet.creditUsd + costUsd).toFixed(4));
    },
    getUserCreditUsd: async () => wallet.creditUsd,
    submitOpenRouterImage: async (): Promise<GenerationSubmitResult> => ({
      request_id: "or-img-1",
      status: "completed",
      images: [{ url: "data:image/png;base64,aGVsbG8=" }],
    }),
    submitGoogleStudioImage: async (): Promise<GenerationSubmitResult> => ({
      request_id: "google-img-1",
      status: "completed",
      images: [{ url: "data:image/png;base64,Z29vZ2xl" }],
    }),
    submitGoogleStudioVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "google-vid-1",
      status: "in_progress",
      status_url: "https://generativelanguage.googleapis.com/v1beta/interactions/google-vid-1",
    }),
    fetchGoogleStudioVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "google-vid-1",
      status: "completed",
      video: { url: "data:video/mp4;base64,AAAA" },
    }),
    submitOpenRouterCanvasVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "or-vid-1",
      status_url: "https://openrouter.ai/api/v1/videos/or-vid-1",
      status: "queued",
    }),
    fetchOpenRouterStatus: async (): Promise<GenerationSubmitResult> => ({
      request_id: "or-vid-1",
      status_url: "https://openrouter.ai/api/v1/videos/or-vid-1",
      status: "completed",
      video: { url: "https://openrouter.ai/api/v1/videos/or-vid-1/content?index=0" },
    }),
    submitMinimaxCanvasImage: async (): Promise<GenerationSubmitResult> => ({
      request_id: "mm-img-1",
      status: "completed",
      images: [{ url: "https://cdn.minimax.io/image.jpg" }],
    }),
    submitMinimaxCanvasVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "mm-vid-1",
      status_url: "https://api.minimax.io/v2/query/video_generation/mm-vid-1",
      status: "queued",
    }),
    fetchMinimaxCanvasVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "mm-vid-1",
      status_url: "https://api.minimax.io/v2/query/video_generation/mm-vid-1",
      status: "completed",
      video: { url: "https://cdn.minimax.io/mm-vid-1.mp4" },
    }),
    submitArgolinkImage: async () => { throw new Error('Unexpected ArgoLink image request'); },
    submitArgolinkCanvasVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "al-vid-1",
      status_url: "https://argolink.io/v1/videos/al-vid-1",
      status: "queued",
    }),
    fetchArgolinkCanvasVideo: async (): Promise<GenerationSubmitResult> => ({
      request_id: "al-vid-1",
      status: "completed",
      video: { url: "https://argolink.io/v1/videos/al-vid-1/file" },
    }),
    createMentalokJob: async (payload): Promise<MentalokJobRecord> => {
      mentalokPayloads.push(payload);
      return { id: "mtk-job-1", status: "queued", modelId: payload.modelId };
    },
    getMentalokJob: async (jobId): Promise<MentalokJobRecord> => ({
      id: jobId,
      status: "completed",
      outputUrl: "https://signed.mentalok.io/temp-output.mp4?sig=expiring",
    }),
    ensureMentalokUrl: async (url) =>
      url.startsWith("data:") ? "https://uploads.mentalok.io/bridged.png" : url,
    persistMedia: async (url, pathname) => {
      persistedCalls.push({ url, pathname });
      return `https://blob.vercel-storage.com/${pathname}`;
    },
    generateCanvasText: async () => ({ text: "mocked text", usage: { inputTokens: 0, outputTokens: 0 } }),
    persistText: async (_text, pathname) => `https://blob.vercel-storage.com/${pathname}`,
    executeScroSyncNode: async () => ({
      outputUrl: "https://blob.example/scro-sync.png",
      outputKind: "image",
    }),
    submitScroAsyncNode: async () => ({
      domainKind: "video",
      externalJobId: new ObjectId().toHexString(),
    }),
    pollScroAsyncJob: async () => ({ status: "running" }),
    enqueueFfmpegWorkerTask: async () => new ObjectId(),
    findWorkerTaskStatus: async () => ({ status: "in_progress" }),
    now: () => new Date("2026-11-20T00:01:00.000Z"),
    ...options.overrides,
  };

  return {
    deps: baseDeps,
    project,
    jobs,
    wallet,
    refundCalls,
    consumeCalls,
    persistedCalls,
    mentalokPayloads,
  };
}

describe("canvas executor", () => {
  for (const queued of [false, true]) {
    for (const duration of [2, 27.2, null, NaN, Infinity, 0, -1, "error"] as const) {
      it(`FLUX edit uses trusted source duration ${duration} (queued=${queued})`, async () => {
        let submittedSeconds: number | undefined;
        const harness = createHarness({
          nodes: [
            { id: "video", type: "media", position: { x: 0, y: 0 }, data: { mediaKind: "video", mediaUrl: "https://blob.example/source.mp4", durationSeconds: 1 } },
            { id: "edit", type: "model", position: { x: 300, y: 0 }, data: { modelId: "openrouter:black-forest-labs/flux-video-edit", prompt: "Restyle", durationSeconds: 9 } },
          ],
          edges: [{ id: "wire", source: "video", sourceHandle: "output", target: "edit", targetHandle: "video" }],
          overrides: {
            probeVideoDurationSec: async (url: string) => {
              assert.equal(url, "https://blob.example/source.mp4");
              if (duration === "error") throw new Error("probe failed");
              return duration;
            },
            submitOpenRouterCanvasVideo: async (input: { durationSeconds?: number }) => {
              submittedSeconds = input.durationSeconds;
              return { request_id: "flux-edit", status: "queued", status_url: "https://openrouter.ai/api/v1/videos/flux-edit" };
            },
          } as Partial<CanvasExecutorDeps>,
        });
        const result = await submitCanvasNodeJob({ clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "edit", queueToWorker: queued, deferWorker: queued }, harness.deps);
        if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
          assert.equal(result.ok, false);
          assert.equal(harness.consumeCalls.length, 0);
          assert.equal(harness.jobs.size, 0);
          assert.equal(submittedSeconds, undefined);
          return;
        }
        assert.equal(result.ok, true);
        if (!result.ok) return;
        const seconds = Math.ceil(duration);
        assert.equal(result.job.inputSnapshot.durationSeconds, seconds);
        assert.equal(result.job.chargedUsd, seconds === 2 ? 0.108 : 1.512);
        if (queued) {
          harness.project.nodes[1].data.durationSeconds = 5;
          await dispatchQueuedCanvasJobById(result.job._id, {
            ...harness.deps,
            findCanvasJobById: async (id) => harness.jobs.get(id.toHexString()) ?? null,
            findTrustedJobProject: async () => harness.project,
          });
        }
        assert.equal(submittedSeconds, seconds);
      });
    }
  }
  it("returns INSUFFICIENT_CREDIT without calling provider when consumeCreditUsd throws insufficient balance", async () => {
    let providerCalled = false;
    const harness = createHarness({
      initialCreditUsd: 0.05,
      nodes: [
        {
          id: "n1",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
            prompt: "Golden hour street photography",
            aspectRatio: "16:9",
          },
        },
      ],
      overrides: {
        submitOpenRouterImage: async () => {
          providerCalled = true;
          throw new Error("should not be called");
        },
      },
    });

    const result = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "n1",
      },
      harness.deps,
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "INSUFFICIENT_CREDIT");
      assert.equal(result.requiredUsd, 0.081);
      assert.equal(result.availableUsd, 0.05);
      assert.equal(result.creditUsd, 0.05);
    }
    assert.equal(providerCalled, false);
    assert.equal(harness.jobs.size, 0);
    assert.equal(harness.refundCalls.length, 0);
  });

  it('rejects changed assistant-approved price or settings before charging', async () => {
    const harness=createHarness({nodes:[{id:'approved',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'A mug',resolution:'2k'}}]});
    const {executionSettings}=await import('@/service/canvas-agent/execution-approval');
    harness.project.activeFlowRun={flowRunId:'f',runnerUserId:'user_1',status:'running',currentWave:1,totalWaves:1,waveIndex:0,waves:[['approved']],activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date(),assistantApproval:{settings:executionSettings(harness.project.nodes,[],['approved']),costs:{approved:0.01}}};
    const result=await submitCanvasNodeJob({clerkUserId:'user_1',canvasId:harness.project._id.toHexString(),nodeId:'approved',flowRunId:'f'},harness.deps);
    assert.equal(result.ok,false);if(!result.ok)assert.match(result.error,/approval changed/);
    assert.equal(harness.jobs.size,0);assert.equal(harness.consumeCalls.length,0);
  });

  it('binds three legitimate text waves to trusted job outputs and rejects collaborator edits', async () => {
    const {executionSettings}=await import('@/service/canvas-agent/execution-approval');
    const {canvasTextUserRates}=await import('@/service/canvas/catalog/text-token-price');
    const {markJobCompleted}=await import('@/service/canvas/execution/job-ledger');
    const modelId='google:gemini-3.8-flash';
    const harness=createHarness({nodes:['a','b','c'].map(id=>({id,type:'model',position:{x:0,y:0},data:{modelId,prompt:id==='a'?'Write a topic':undefined}})),edges:[{id:'ab',source:'a',sourceHandle:'output',target:'b',targetHandle:'prompt'},{id:'bc',source:'b',sourceHandle:'output',target:'c',targetHandle:'prompt'}]});
    harness.deps.enqueueCanvasNodeWorkerTask=async()=>{};
    const rates=canvasTextUserRates(modelId,harness.deps.now());
    harness.project.activeFlowRun={flowRunId:'f',runnerUserId:'user_1',status:'running',currentWave:1,totalWaves:3,waveIndex:0,waves:[['a'],['b'],['c']],activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date(),assistantApproval:{settings:executionSettings(harness.project.nodes,harness.project.edges,['a','b','c']),costs:{a:null,b:null,c:null},tokenRates:{a:rates,b:rates,c:rates}}};
    const submit=(nodeId:string)=>submitCanvasNodeJob({clerkUserId:'user_1',canvasId:harness.project._id.toHexString(),nodeId,flowRunId:'f',queueToWorker:true},harness.deps);
    const a=await submit('a');assert.ok(a.ok);if(!a.ok)return;
    await markJobCompleted(a.job,{outputUrl:'https://blob/a.txt',outputKind:'text',extraNodePatch:{text:'Trusted A'}},harness.deps);
    assert.equal((await submit('b')).ok, false); // Publication alone does not release the scheduler's reservation.
    harness.project.activeFlowRun.settledNodeIds = ['a'];
    harness.project.nodes[0].data.text='Collaborator edited A';
    const blocked=await submit('b');assert.equal(blocked.ok,false);assert.equal(harness.jobs.size,1);
    harness.project.nodes[0].data.text='Trusted A';
    harness.project.nodes[0].data.outputUrl='https://attacker/changed.txt';
    assert.equal((await submit('b')).ok,false);
    harness.project.nodes[0].data.outputUrl='https://blob/a.txt';
    const savedJob=harness.jobs.get(a.job._id.toHexString())!;
    savedJob.flowRunId='another-flow';
    assert.equal((await submit('b')).ok,false);
    savedJob.flowRunId='f';
    const b=await submit('b');assert.ok(b.ok);if(!b.ok)return;
    assert.equal(b.job.inputSnapshot.prompt,'Trusted A');assert.deepEqual(b.job.approvedTokenRates,rates);
    await markJobCompleted(b.job,{outputUrl:'https://blob/b.txt',outputKind:'text',extraNodePatch:{text:'Trusted B'}},harness.deps);
    harness.project.activeFlowRun.settledNodeIds = ['a', 'b'];
    const c=await submit('c');assert.ok(c.ok);if(c.ok)assert.equal(c.job.inputSnapshot.prompt,'Trusted B');
    assert.equal(harness.jobs.size,3);assert.equal(harness.consumeCalls.length,0);
  });

  it('rejects a date-dependent token rate change before any paid work', async () => {
    const {executionSettings}=await import('@/service/canvas-agent/execution-approval');
    const {canvasTextUserRates}=await import('@/service/canvas/catalog/text-token-price');
    const modelId='google:gemini-3.8-flash';
    const harness=createHarness({nodes:[{id:'a',type:'model',position:{x:0,y:0},data:{modelId,prompt:'Hello'}}],overrides:{now:()=>new Date('2027-01-01T00:00:00Z')}});
    harness.project.activeFlowRun={flowRunId:'f',runnerUserId:'user_1',status:'running',currentWave:1,totalWaves:1,waveIndex:0,waves:[['a']],activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date(),assistantApproval:{settings:executionSettings(harness.project.nodes,[],['a']),costs:{a:null},tokenRates:{a:canvasTextUserRates(modelId,new Date('2026-12-31T23:59:59Z'))}}};
    const result=await submitCanvasNodeJob({clerkUserId:'user_1',canvasId:harness.project._id.toHexString(),nodeId:'a',flowRunId:'f',queueToWorker:true},harness.deps);
    assert.equal(result.ok,false);assert.equal(harness.jobs.size,0);assert.equal(harness.consumeCalls.length,0);
  });

  it('previews authoritative prices without charging, persisting or dispatching', async () => {
    const harness = createHarness({nodes:[{id:'preview',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'A mug',resolution:'2k'}}]});
    const marker = new Error('prepared'); let cost = -1;
    await assert.rejects(submitCanvasNodeJob({clerkUserId:'user_1',canvasId:harness.project._id.toHexString(),nodeId:'preview'},harness.deps,{prepared:value=>{cost=value;throw marker;}}),error=>error===marker);
    assert.equal(cost,0.162); assert.equal(harness.jobs.size,0); assert.equal(harness.consumeCalls.length,0); assert.equal(harness.persistedCalls.length,0);
  });

  it("submits OpenRouter image synchronously, persists to Blob, updates node outputUrl & thumbnailUrl, and keeps chargedUsd", async () => {
    const harness = createHarness({
      initialCreditUsd: 1.0,
      nodes: [
        {
          id: "img-node",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
            prompt: "Studio product shot of a ceramic mug",
            aspectRatio: "1:1",
            resolution: "2k",
          },
        },
      ],
    });

    const result = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "img-node",
      },
      harness.deps,
    );

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.job.status, "completed");
      assert.equal(result.job.chargedUsd, 0.162);
      assert.equal(result.job.outputKind, "image");
      assert.match(result.job.outputUrl || "", /^https:\/\/blob\.vercel-storage\.com\/canvas\/user_1\/.+\.png$/);
      assert.equal(result.creditUsd, 0.838);
    }
    assert.equal(harness.persistedCalls.length, 1);
    assert.equal(harness.persistedCalls[0]?.url, "data:image/png;base64,aGVsbG8=");
    assert.equal(harness.refundCalls.length, 0);

    const updatedNode = harness.project.nodes.find((n) => n.id === "img-node");
    assert.equal(updatedNode?.data.status, "completed");
    assert.equal(updatedNode?.data.outputKind, "image");
    assert.equal(updatedNode?.data.lastCostUsd, 0.162);
    assert.equal(updatedNode?.data.outputUrl, harness.project.thumbnailUrl);
  });

  it("sends a Nano Banana 2.1 node to Google AI Studio with its wired reference images in order", async () => {
    const calls: Array<{ model: string; prompt: string; referenceImageUrls?: Array<string | undefined> }> = [];
    let openRouterCalled = false;
    const harness = createHarness({
      initialCreditUsd: 1.0,
      nodes: [
        { id: "ref-a", type: "media", position: { x: 0, y: 0 }, data: { mediaKind: "image", mediaUrl: "https://blob.vercel-storage.com/a.png" } },
        { id: "ref-b", type: "media", position: { x: 0, y: 0 }, data: { mediaKind: "image", mediaUrl: "https://blob.vercel-storage.com/b.png" } },
        {
          id: "nb",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "google:gemini-nano-banana-2.1", prompt: "Whiteboard still", aspectRatio: "9:16" },
        },
      ],
      edges: [
        { id: "e1", source: "ref-a", sourceHandle: "output", target: "nb", targetHandle: "refImages" },
        { id: "e2", source: "ref-b", sourceHandle: "output", target: "nb", targetHandle: "refImages" },
      ],
      overrides: {
        submitGoogleStudioImage: async (input) => {
          calls.push(input);
          return { request_id: "g1", status: "completed", images: [{ url: "data:image/png;base64,Z29vZ2xl" }] };
        },
        submitOpenRouterImage: async () => {
          openRouterCalled = true;
          throw new Error("should not be called");
        },
      },
    });

    const result = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "nb" },
      harness.deps,
    );

    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.job.chargedUsd, 0.0605);
    assert.equal(openRouterCalled, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.model, "gemini-nano-banana-2.1");
    assert.equal(calls[0]?.prompt, "Whiteboard still");
    // An identical manual rerun records the same fingerprint but still dispatches.
    assert.ok(result.ok);
    const fingerprint = result.job.inputSnapshot.generationFingerprint;
    assert.match(String(fingerprint), /^v1:[a-f0-9]{64}$/);
    const rerun = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "nb" },
      harness.deps,
    );
    assert.ok(rerun.ok);
    assert.equal(rerun.job.inputSnapshot.generationFingerprint, fingerprint);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0]?.referenceImageUrls, [
      "https://blob.vercel-storage.com/a.png",
      "https://blob.vercel-storage.com/b.png",
    ]);
  });

  it("submits Mentalok video asynchronously with mapped keyframes/refAudio/refImages, then polls and persists expiring URL to Blob", async () => {
    const harness = createHarness({
      initialCreditUsd: 2.0,
      nodes: [
        {
          id: "start-media",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "image", mediaUrl: "data:image/png;base64,c3RhcnQ=" },
        },
        {
          id: "end-media",
          type: "media",
          position: { x: 0, y: 100 },
          data: { mediaKind: "image", mediaUrl: "https://blob.vercel-storage.com/end.png" },
        },
        {
          id: "audio-media",
          type: "media",
          position: { x: 0, y: 200 },
          data: { mediaKind: "audio", mediaUrl: "https://blob.vercel-storage.com/voice.mp3" },
        },
        {
          id: "ref-media",
          type: "media",
          position: { x: 0, y: 300 },
          data: { mediaKind: "image", mediaUrl: "https://blob.vercel-storage.com/char.png" },
        },
        {
          id: "vid-node",
          type: "model",
          position: { x: 300, y: 0 },
          data: {
            modelId: "mentalok:minimax-h3-ref2va",
            presetId: "h3-ref2va-768p",
            prompt: "Character walks forward speaking calmly",
          },
        },
      ],
      edges: [
        { id: "e1", source: "start-media", sourceHandle: "output", target: "vid-node", targetHandle: "startImage" },
        { id: "e2", source: "end-media", sourceHandle: "output", target: "vid-node", targetHandle: "endImage" },
        { id: "e3", source: "audio-media", sourceHandle: "output", target: "vid-node", targetHandle: "refAudio" },
        { id: "e4", source: "ref-media", sourceHandle: "output", target: "vid-node", targetHandle: "refImages" },
      ],
    });

    const submitted = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "vid-node",
      },
      harness.deps,
    );

    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;

    assert.equal(submitted.job.status, "running");
    assert.equal(submitted.job.externalJobId, "mtk-job-1");
    assert.equal(submitted.job.chargedUsd, 0.378); // 0.21 * 1.8
    assert.equal(submitted.creditUsd, 1.622);

    // Verify Mentalok payload mapped data: startImage via ensureMentalokUrl, keyframes, refAudioUrl, refImages.
    assert.equal(harness.mentalokPayloads.length, 1);
    assert.deepEqual(harness.mentalokPayloads[0]?.keyframes, {
      startImage: "https://uploads.mentalok.io/bridged.png",
      endImage: "https://blob.vercel-storage.com/end.png",
    });
    assert.equal(harness.mentalokPayloads[0]?.refAudioUrl, "https://blob.vercel-storage.com/voice.mp3");
    assert.deepEqual(harness.mentalokPayloads[0]?.refImages, ["https://blob.vercel-storage.com/char.png"]);

    const polled = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [submitted.job._id.toHexString()],
      },
      harness.deps,
    );

    assert.equal(polled.jobs.length, 1);
    assert.equal(polled.jobs[0]?.status, "completed");
    assert.equal(polled.jobs[0]?.outputKind, "video");
    assert.match(polled.jobs[0]?.outputUrl || "", /^https:\/\/blob\.vercel-storage\.com\/canvas\/user_1\/.+\.mp4$/);
    assert.equal(harness.persistedCalls.length, 1);
    assert.equal(harness.persistedCalls[0]?.url, "https://signed.mentalok.io/temp-output.mp4?sig=expiring");

    const updatedNode = harness.project.nodes.find((n) => n.id === "vid-node");
    assert.equal(updatedNode?.data.status, "completed");
    assert.equal(updatedNode?.data.outputUrl, polled.jobs[0]?.outputUrl);
    assert.equal(harness.refundCalls.length, 0);
  });

  it("maps single-frame Mentalok TI2V startImage to imageUrl instead of keyframes", async () => {
    const harness = createHarness({
      initialCreditUsd: 1.0,
      nodes: [
        {
          id: "start-img",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "image", mediaUrl: "https://blob.vercel-storage.com/frame.png" },
        },
        {
          id: "wan-node",
          type: "model",
          position: { x: 300, y: 0 },
          data: {
            modelId: "mentalok:wan-2-2",
            prompt: "Gentle wind blowing through trees",
          },
        },
      ],
      edges: [
        { id: "e1", source: "start-img", sourceHandle: "output", target: "wan-node", targetHandle: "startImage" },
      ],
    });

    const submitted = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "wan-node",
      },
      harness.deps,
    );

    assert.equal(submitted.ok, true);
    assert.equal(harness.mentalokPayloads[0]?.imageUrl, "https://blob.vercel-storage.com/frame.png");
    assert.equal(harness.mentalokPayloads[0]?.keyframes, undefined);
  });

  it("refunds exactly once with spendEventKey and marks job failed when provider submission throws", async () => {
    const harness = createHarness({
      initialCreditUsd: 1.0,
      nodes: [
        {
          id: "err-node",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
            prompt: "Fail during submit",
          },
        },
      ],
      overrides: {
        submitOpenRouterImage: async () => {
          throw new Error("OpenRouter 503 upstream timeout");
        },
      },
    });

    const result = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "err-node",
      },
      harness.deps,
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "PROVIDER_ERROR");
      assert.match(result.error, /503 upstream timeout/);
      assert.equal(result.creditUsd, 1.0);
      assert.equal(result.job?.status, "failed");
    }
    assert.equal(harness.consumeCalls.length, 1);
    assert.equal(harness.refundCalls.length, 1);
    assert.equal(harness.refundCalls[0]?.costUsd, 0.081);
    assert.equal(harness.refundCalls[0]?.spendEventKey, `canvas:${[...harness.jobs.values()][0]!._id.toHexString()}`);
    assert.equal(harness.wallet.creditUsd, 1.0);

    const updatedNode = harness.project.nodes.find((n) => n.id === "err-node");
    assert.equal(updatedNode?.data.status, "failed");
    assert.match(updatedNode?.data.lastError || "", /503 upstream timeout/);
  });

  it("refunds exactly once on provider polling failure and never double-refunds on repeated or concurrent polls", async () => {
    const harness = createHarness({
      initialCreditUsd: 1.0,
      nodes: [
        {
          id: "vid-node",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "mentalok:wan-2-1",
            prompt: "Will fail remotely",
          },
        },
      ],
      overrides: {
        getMentalokJob: async (jobId) => ({
          id: jobId,
          status: "failed",
          error: "GPU OOM on worker",
        }),
      },
    });

    const submitted = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "vid-node",
      },
      harness.deps,
    );
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;

    const jobId = submitted.job._id.toHexString();
    assert.equal(harness.wallet.creditUsd, 0.856); // 1.0 - (0.08 * 1.8)

    // First poll sees remote failure -> refunds once.
    const poll1 = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [jobId],
      },
      harness.deps,
    );
    assert.equal(poll1.jobs[0]?.status, "failed");
    assert.equal(poll1.jobs[0]?.error, "GPU OOM on worker");
    assert.equal(poll1.creditUsd, 1.0);
    assert.equal(harness.refundCalls.length, 1);

    // Second poll of the same failed job must NOT refund again.
    const poll2 = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [jobId],
      },
      harness.deps,
    );
    assert.equal(poll2.jobs[0]?.status, "failed");
    assert.equal(poll2.creditUsd, 1.0);
    assert.equal(harness.refundCalls.length, 1);

    // Direct concurrent calls to refundCanvasJobOnce must also be strictly idempotent.
    const [r1, r2] = await Promise.all([
      refundCanvasJobOnce(jobId, "user_1", harness.deps),
      refundCanvasJobOnce(jobId, "user_1", harness.deps),
    ]);
    assert.equal(r1.refunded, false);
    assert.equal(r2.refunded, false);
    assert.equal(harness.refundCalls.length, 1);
    assert.equal(harness.wallet.creditUsd, 1.0);
  });

  it("keeps job running on transient persistMedia failure during poll and succeeds on next poll without double-charging", async () => {
    let persistAttempts = 0;
    const harness = createHarness({
      initialCreditUsd: 1.17,
      nodes: [
        {
          id: "or-vid",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "openrouter:minimax/hailuo-3",
            prompt: "Ocean waves at sunset",
            durationSeconds: 5,
          },
        },
      ],
      overrides: {
        persistMedia: async (url, pathname) => {
          persistAttempts += 1;
          if (persistAttempts === 1) {
            throw new Error("Transient Vercel Blob 503");
          }
          return `https://blob.vercel-storage.com/${pathname}`;
        },
      },
    });

    const submitted = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "or-vid",
      },
      harness.deps,
    );
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    assert.equal(submitted.job.provider, "minimax");
    assert.match(submitted.job.statusUrl || "", /^https:\/\/api\.minimax\.io\//);

    const jobId = submitted.job._id.toHexString();
    // First poll hits transient Blob error -> stays running, no refund.
    const poll1 = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [jobId],
      },
      harness.deps,
    );
    assert.equal(poll1.jobs[0]?.status, "running");
    assert.equal(harness.refundCalls.length, 0);
    assert.equal(harness.consumeCalls.length, 1);

    // Second poll succeeds and persists permanently.
    const poll2 = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [jobId],
      },
      harness.deps,
    );
    assert.equal(poll2.jobs[0]?.status, "completed");
    assert.match(poll2.jobs[0]?.outputUrl || "", /^https:\/\/blob\.vercel-storage\.com\/canvas\/user_1\/.+\.mp4$/);
    assert.equal(harness.refundCalls.length, 0);
    assert.equal(harness.consumeCalls.length, 1);
  });

  it("rejects Mentalok execution cleanly before charging when MENTALOK_AI_STUDIO_API_KEY is missing", async () => {
    const harness = createHarness({
      initialCreditUsd: 5.0,
      hasMentalokKey: false,
      nodes: [
        {
          id: "flux-node",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "mentalok:flux-schnell",
            prompt: "Minimalist chair",
          },
        },
      ],
    });

    const result = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "flux-node",
      },
      harness.deps,
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "PROVIDER_UNAVAILABLE");
    }
    assert.equal(harness.consumeCalls.length, 0);
    assert.equal(harness.wallet.creditUsd, 5.0);
  });

  for (const queued of [false, true]) it(`Run Anyway accepts only the confirmed outdated version and charges once (queued=${queued})`, async () => {
    const harness = createHarness({
      nodes: [
        { id: 'img', type: 'model', position: { x: 0, y: 0 }, data: {
          modelId: 'mentalok:flux-2-klein-4b', status: 'completed', outputUrl: 'old.png', staleOutputUrl: 'old.png',
        } },
        { id: 'vid', type: 'model', position: { x: 280, y: 0 }, data: {
          modelId: 'mentalok:wan-2-2', prompt: 'Slow cinematic dolly-in', presetId: 'wan22-portrait',
        } },
      ],
      edges: [{ id: 'wire', source: 'img', sourceHandle: 'output', target: 'vid', targetHandle: 'startImage' }],
    });
    const run = (outputUrl: string) => {
      const inputs = [{ id: 'img', outputUrl }];
      if (queued) harness.project.activeFlowRun = {
        flowRunId:'flow', runnerUserId:'user_1', status:'running', currentWave:1, totalWaves:2, waveIndex:0,
        waves:[['img'],['vid']], waitForNodeIds:['img'], activeWaveJobIds:[], failedNodeIds:[],
        startedAt:new Date(), updatedAt:new Date(), outdatedApprovals:[{ nodeId:'vid', inputs }],
      };
      return submitCanvasNodeJob({ clerkUserId:'user_1', canvasId:harness.project._id.toHexString(), nodeId:'vid',
        deferWorker:true, queueToWorker:true, ...(queued ? { flowRunId:'flow' } : { outdatedInputs:inputs }) }, harness.deps);
    };
    assert.equal((await run('different.png')).ok, false);
    const result = await run('old.png');
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(harness.consumeCalls.length, 1);
    assert.equal(harness.project.nodes[0].data.staleOutputUrl, 'old.png');
  });

  it("blocks direct submission for both cleared and intact outdated previews without consent", async () => {
    const harness = createHarness({
      nodes: [
        { id: "img", type: "model", position: { x: 0, y: 0 }, data: {
          modelId: "mentalok:flux-2-klein-4b", status: "completed", outputUrl: "old.png", staleOutputUrl: "old.png",
        } },
        { id: "vid", type: "model", position: { x: 280, y: 0 }, data: {
          modelId: "mentalok:wan-2-2", prompt: "Slow cinematic dolly-in", presetId: "wan22-portrait",
        } },
      ],
      edges: [{ id: "wire", source: "img", sourceHandle: "output", target: "vid", targetHandle: "startImage" }],
    });
    const input = { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "vid", deferWorker: true };
    // Losing the preview URL must not let hydration pick an even older job.
    delete harness.project.nodes[0]!.data.outputUrl;
    harness.deps.findCompletedJobOutputs = async () => ["old.png", "older.png"].map((outputUrl, index) => ({
      _id: new ObjectId(), nodeId: "img", status: "completed", outputUrl, updatedAt: new Date(1000 - index),
    } as CanvasJob));
    const wiped = await submitCanvasNodeJob(input, harness.deps);
    assert.ok(!wiped.ok && wiped.upstreamPending);
    assert.equal(harness.project.nodes[0]!.data.outputUrl, undefined);
    assert.equal(harness.jobs.size, 0);
    assert.equal(harness.consumeCalls.length, 0);
    harness.project.nodes[0]!.data.outputUrl = "old.png";
    const blocked = await submitCanvasNodeJob(input, harness.deps);
    assert.ok(!blocked.ok && blocked.upstreamPending);
    assert.equal(harness.jobs.size, 0);
    assert.equal(harness.consumeCalls.length, 0);
  });

  it("runs a downstream video from a completed upstream job when the node outputUrl was wiped", async () => {
    const harness = createHarness({
      initialCreditUsd: 5,
      nodes: [
        {
          id: "img",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "mentalok:flux-2-klein-4b", status: "idle" },
        },
        {
          id: "vid",
          type: "model",
          position: { x: 280, y: 0 },
          data: {
            modelId: "mentalok:wan-2-2",
            prompt: "Slow cinematic dolly-in",
            presetId: "wan22-portrait",
          },
        },
      ],
      edges: [
        {
          id: "e-img-vid",
          source: "img",
          sourceHandle: "output",
          target: "vid",
          targetHandle: "startImage",
        },
      ],
    });
    const finishedAt = new Date("2026-11-20T00:00:30.000Z");
    harness.jobs.set("job-img", {
      _id: new ObjectId(),
      clerkUserId: "user_1",
      canvasId: harness.project._id,
      nodeId: "img",
      provider: "mentalok",
      modelId: "mentalok:flux-2-klein-4b",
      providerModelId: "flux-2-klein-4b",
      status: "completed",
      inputSnapshot: {},
      chargedUsd: 0.005,
      outputUrl: "https://blob.example/flux.png",
      outputKind: "image",
      createdAt: new Date("2026-11-20T00:00:00.000Z"),
      updatedAt: finishedAt,
    });

    const result = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "vid",
      },
      harness.deps,
    );

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(
      harness.mentalokPayloads[0]?.imageUrl,
      "https://blob.example/flux.png",
    );
    assert.equal(
      harness.project.nodes.find((node) => node.id === "img")?.data.outputUrl,
      "https://blob.example/flux.png",
    );
    assert.equal(
      harness.project.nodes.find((node) => node.id === "img")?.data.status,
      "completed",
    );
  });

  it("rejects a closed GPU swap render before charging", async () => {
    const harness = createHarness({
      initialCreditUsd: 100,
      overrides: { enqueueCanvasNodeWorkerTask: async () => {} },
      nodes: [
        { id: "src", type: "media", position: { x: 0, y: 0 }, data: { mediaKind: "video", mediaUrl: "https://x/v.mp4" } },
        {
          id: "r",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "scro:swap-render",
            durationSeconds: 10,
            aspectRatio: "9:16",
            prompt: "",
            toolParams: { swapMode: "character" },
          },
        },
      ],
      edges: [
        { id: "e1", source: "src", sourceHandle: "output", target: "r", targetHandle: "video" },
      ],
    });
    const result = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "r", queueToWorker: true },
      harness.deps,
    );
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.match(String("error" in result ? result.error : ""), /暫時關閉/);
    const spec = findCanvasModel("scro:swap-render")!;
    assert.equal(spec.available, false);
    assert.notEqual(estimateCanvasModelCostUsd(spec, { durationSeconds: 4 }), estimateCanvasModelCostUsd(spec, { durationSeconds: 10 }));
    assert.deepEqual(harness.consumeCalls, []);
  });

  it("skips consumeCreditUsd for $0 ffmpeg:concat, enqueues canvas_ffmpeg worker task, and polls completion", async () => {
    const workerTaskId = new ObjectId();
    let enqueuedKind = "";
    const harness = createHarness({
      initialCreditUsd: 1,
      nodes: [
        {
          id: "v1",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "video", mediaUrl: "https://blob.example/a.mp4" },
        },
        {
          id: "v2",
          type: "media",
          position: { x: 0, y: 120 },
          data: { mediaKind: "video", mediaUrl: "https://blob.example/b.mp4" },
        },
        {
          id: "concat",
          type: "model",
          position: { x: 300, y: 0 },
          data: { modelId: "ffmpeg:concat", presetId: "pad-200ms" },
        },
      ],
      edges: [
        { id: "e1", source: "v1", sourceHandle: "output", target: "concat", targetHandle: "videos" },
        { id: "e2", source: "v2", sourceHandle: "output", target: "concat", targetHandle: "videos" },
      ],
      overrides: {
        enqueueFfmpegWorkerTask: async ({ jobIdHex }) => {
          enqueuedKind = `canvas_ffmpeg:${jobIdHex}`;
          return workerTaskId;
        },
        findWorkerTaskStatus: async () => ({ status: "completed" }),
      } as Partial<CanvasExecutorDeps>,
    });

    const submitted = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "concat",
      },
      harness.deps,
    );
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    assert.equal(harness.consumeCalls.length, 0);
    assert.equal(harness.wallet.creditUsd, 1);
    assert.match(enqueuedKind, /^canvas_ffmpeg:/);
    assert.equal(submitted.job.domainKind, "worker_ffmpeg");

    // Simulate worker updating canvas_jobs outputUrl
    const stored = harness.jobs.get(submitted.job._id.toHexString())!;
    stored.status = "completed";
    stored.outputUrl = "https://blob.example/concat.mp4";
    stored.outputKind = "video";

    const polled = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [submitted.job._id.toHexString()],
      },
      harness.deps,
    );
    assert.equal(polled.jobs[0]?.status, "completed");
    assert.equal(polled.jobs[0]?.outputUrl, "https://blob.example/concat.mp4");
  });

  it('freezes the wired SVG source and bills a vertical animation at its submitted settings', async () => {
    const position = { x: 0, y: 0 };
    const scene = { width: 1024, height: 1024, elements: [{ type: 'circle', x: 50, y: 50, r: 20 }] };
    const h = createHarness({
      nodes: [
        { id: 'svg', type: 'model', position, data: { modelId: 'scro:svg-image', prompt: 'circle', status: 'completed', outputKind: 'image', outputUrl: 'https://blob.example/circle.png', motionArtwork: { scene } } },
        { id: 'animate', type: 'model', position, data: { modelId: 'scro:svg-animation', prompt: 'bounce', aspectRatio: '9:16', resolution: '1080p', durationSeconds: 6 } },
      ],
      edges: [{ id: 'wire', source: 'svg', sourceHandle: 'output', target: 'animate', targetHandle: 'refImages' }],
      overrides: { executeScroSyncNode: async request => {
        assert.deepEqual(request.upstreamScene, scene);
        return { outputUrl: 'https://blob.example/render.mp4', outputKind: 'video' };
      } },
    });
    const result = await submitCanvasNodeJob({ clerkUserId: 'user_1', canvasId: h.project._id.toHexString(), nodeId: 'animate' }, h.deps);
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.job.chargedUsd, 0.2483);
    assert.equal(result.job.status, 'completed');
    assert.deepEqual(result.job.inputSnapshot.upstreamScene, scene);
  });

  it('persists, polls and restores generated motion artwork with the rendered file', async () => {
    const motionArtwork = { scene: { title: 'Demo' }, firstUrl: 'first.png', lastUrl: 'last.png', svgUrl: 'scene.svg', underlayUrl: 'base.png' };
    const h = createHarness({
      nodes: [{ id: 'svg', type: 'model', position: { x: 0, y: 0 },
        data: { modelId: 'scro:svg-image', prompt: 'A circle', aspectRatio: '4:5', resolution: '2k' } }],
      overrides: { executeScroSyncNode: async () => ({ outputUrl: 'https://blob.example/render.png', outputKind: 'image', motionArtwork }) },
    });
    const context = { clerkUserId: 'user_1', canvasId: h.project._id.toHexString() };
    const result = await submitCanvasNodeJob({ ...context, nodeId: 'svg' }, h.deps);
    assert.ok(result.ok, JSON.stringify(result));
    assert.deepEqual(h.project.nodes[0].data.motionArtwork, motionArtwork);
    const { jobs } = await pollCanvasJobs({ ...context, jobIds: [result.job._id.toHexString()] }, h.deps);
    const { serializeCanvasJob } = await import('@/presentation/serialize/canvas');
    assert.deepEqual(serializeCanvasJob(jobs[0]).motionArtwork, motionArtwork);
    assert.deepEqual(jobs[0].outputNodePatch?.motionArtwork, motionArtwork);
    delete h.project.nodes[0].data.motionArtwork;
    const { restoreGenerationNodes } = await import('../history/generation');
    assert.deepEqual(restoreGenerationNodes(h.project, 'svg', jobs[0])?.[0].data.motionArtwork, motionArtwork);
  });

  it("charges $0.02 for scro:tts synchronously and outputs audio kind", async () => {
    const harness = createHarness({
      initialCreditUsd: 1,
      nodes: [
        {
          id: "tts",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "scro:tts", prompt: "大家好，歡迎來到 Scro" },
        },
      ],
      overrides: {
        executeScroSyncNode: async () => ({
          outputUrl: "https://blob.example/canvas/user_1/tts.mp3",
          outputKind: "audio",
        }),
      } as Partial<CanvasExecutorDeps>,
    });

    const res = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "tts",
      },
      harness.deps,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.job.status, "completed");
    assert.equal(res.job.outputKind, "audio");
    assert.equal(res.creditUsd, 0.98);
    assert.equal(harness.project.nodes[0]?.data.outputKind, "audio");
  });

  it("rejects scro:talking-head without startImage or characterId before charging", async () => {
    const harness = createHarness({
      initialCreditUsd: 5,
      nodes: [
        {
          id: "th",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "scro:talking-head", prompt: "Hello world" },
        },
      ],
    });

    const res = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "th",
      },
      harness.deps,
    );
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "INVALID_INPUTS");
    assert.equal(harness.consumeCalls.length, 0);
  });

  it("dispatches scro:explainer asynchronously, polls domain job, and refunds once on failure", async () => {
    let pollStage: "running" | "failed" = "running";
    const domainId = new ObjectId().toHexString();
    const harness = createHarness({
      initialCreditUsd: 10,
      nodes: [
        {
          id: "exp",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "scro:explainer", prompt: "Explain compound interest", durationSeconds: 30 },
        },
      ],
      overrides: {
        submitScroAsyncNode: async () => ({
          domainKind: "video",
          externalJobId: domainId,
        }),
        pollScroAsyncJob: async () =>
          pollStage === "running"
            ? { status: "running" }
            : { status: "failed", error: "Phase A failed" },
      } as Partial<CanvasExecutorDeps>,
    });

    const res = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "exp",
      },
      harness.deps,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.job.status, "running");
    assert.equal(res.job.domainKind, "video");
    assert.equal(harness.wallet.creditUsd, 2.6775); // 10 - 7.3225

    pollStage = "failed";
    const polled = await pollCanvasJobs(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        jobIds: [res.job._id.toHexString()],
      },
      harness.deps,
    );
    assert.equal(polled.jobs[0]?.status, "failed");
    assert.equal(polled.creditUsd, 10);
    assert.equal(harness.refundCalls.length, 1);
  });

  it("probes refAudio duration for scro:talking-head billing and stores duration in snapshot", async () => {
    const harness = createHarness({
      initialCreditUsd: 20,
      nodes: [
        {
          id: "aud",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "audio", mediaUrl: "https://blob.example/speech.mp3" },
        },
        {
          id: "th",
          type: "model",
          position: { x: 300, y: 0 },
          data: {
            modelId: "scro:talking-head",
            toolParams: { characterId: "char-1" },
          },
        },
      ],
      edges: [
        { id: "e1", source: "aud", sourceHandle: "output", target: "th", targetHandle: "refAudio" },
      ],
      overrides: {
        probeAudioDurationSec: async () => 25,
        ownsCanvasResource: async (kind, id, owner) => kind === 'character' && id === 'char-1' && owner === 'user_1',
        submitScroAsyncNode: async () => ({
          domainKind: "video",
          externalJobId: new ObjectId().toHexString(),
        }),
      } as Partial<CanvasExecutorDeps>,
    });
    harness.project.resourceGrants = [{ kind: 'character', id: 'char-1', ownerUserId: 'user_1' }];

    const res = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "th",
      },
      harness.deps,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.job.chargedUsd, 2.25);
    assert.equal(res.job.inputSnapshot.durationSeconds, 25);
  });

  it("sizes HeyGen Avatar IV to the wired voice for both price and submit", async () => {
    const submitted: Array<{ durationSeconds?: number }> = [];
    const harness = createHarness({
      initialCreditUsd: 50,
      nodes: [
        {
          id: "img",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "image", mediaUrl: "https://blob.example/face.png" },
        },
        {
          id: "aud",
          type: "media",
          position: { x: 0, y: 300 },
          data: { mediaKind: "audio", mediaUrl: "https://blob.example/speech.mp3" },
        },
        {
          id: "hg",
          type: "model",
          position: { x: 300, y: 0 },
          data: { modelId: "openrouter:heygen/avatar-iv", durationSeconds: 5, prompt: "Walk forward", toolParams: { avatarTemplate: "walk" } },
        },
      ],
      edges: [
        { id: "e1", source: "img", sourceHandle: "output", target: "hg", targetHandle: "startImage" },
        { id: "e2", source: "aud", sourceHandle: "output", target: "hg", targetHandle: "refAudio" },
      ],
      overrides: {
        probeAudioDurationSec: async () => 89.2,
        submitOpenRouterCanvasVideo: async (input: { durationSeconds?: number }) => {
          submitted.push(input);
          return {
            request_id: "or-vid-1",
            status_url: "https://openrouter.ai/api/v1/videos/or-vid-1",
            status: "queued",
          };
        },
      } as Partial<CanvasExecutorDeps>,
    });

    const res = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "hg" },
      harness.deps,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.job.chargedUsd, 8.1);
    assert.equal(Reflect.get(submitted[0], "expressiveness"), "high");
    assert.equal(submitted[0]?.durationSeconds, 90);
  });

  // Avatar 6 user price is the 1080p SKU × 1.8: Turbo $0.09/s, Avatar 6 $0.18/s.
  for (const scenario of [
    { modelId: "openrouter:heygen/heygen-avatar-6-turbo", probed: 89.2, seconds: 90, usd: 8.1 },
    { modelId: "openrouter:heygen/heygen-avatar-6", probed: 89.2, seconds: 90, usd: 16.2 },
    { modelId: "openrouter:heygen/heygen-avatar-6-turbo", probed: 300 },
    { modelId: "openrouter:heygen/avatar-iv", probed: 120.1 },
    { modelId: "openrouter:heygen/avatar-iv", probed: null },
  ]) {
    it(`sizes ${scenario.modelId} to ${scenario.probed}s of voice (cap 120s) for price and submit`, async () => {
      const submitted: Array<{ durationSeconds?: number }> = [];
      const harness = createHarness({
        initialCreditUsd: 50,
        nodes: [
          {
            id: "img",
            type: "media",
            position: { x: 0, y: 0 },
            data: { mediaKind: "image", mediaUrl: "https://blob.example/face.png" },
          },
          {
            id: "aud",
            type: "media",
            position: { x: 0, y: 300 },
            data: { mediaKind: "audio", mediaUrl: "https://blob.example/speech.mp3" },
          },
          {
            id: "hg",
            type: "model",
            position: { x: 300, y: 0 },
            data: { modelId: scenario.modelId, durationSeconds: 5 },
          },
        ],
        edges: [
          { id: "e1", source: "img", sourceHandle: "output", target: "hg", targetHandle: "startImage" },
          { id: "e2", source: "aud", sourceHandle: "output", target: "hg", targetHandle: "refAudio" },
        ],
        overrides: {
          probeAudioDurationSec: async () => scenario.probed,
          submitOpenRouterCanvasVideo: async (input: { durationSeconds?: number }) => {
            submitted.push(input);
            return {
              request_id: "or-vid-1",
              status_url: "https://openrouter.ai/api/v1/videos/or-vid-1",
              status: "queued",
            };
          },
        } as Partial<CanvasExecutorDeps>,
      });

      const res = await submitCanvasNodeJob(
        { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "hg" },
        harness.deps,
      );
      if (scenario.seconds === undefined) {
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.code, "INVALID_INPUTS");
        assert.equal(submitted.length, 0);
        assert.equal(await harness.deps.getUserCreditUsd("user_1"), 50);
        return;
      }
      assert.equal(res.ok, true);
      if (!res.ok) return;
      assert.equal(res.job.chargedUsd, scenario.usd);
      assert.equal(res.job.inputSnapshot.durationSeconds, scenario.seconds);
      assert.equal(submitted[0]?.durationSeconds, scenario.seconds);
    });
  }

  it("uses toolParams.durationPreset for scro:explainer billing even when node.data.durationSeconds is stale", async () => {
    const harness = createHarness({
      initialCreditUsd: 20,
      nodes: [
        {
          id: "exp",
          type: "model",
          position: { x: 0, y: 0 },
          data: {
            modelId: "scro:explainer",
            prompt: "Explain inflation",
            durationSeconds: 30,
            toolParams: { durationPreset: "60s" },
          },
        },
      ],
      overrides: {
        submitScroAsyncNode: async () => ({
          domainKind: "video",
          externalJobId: new ObjectId().toHexString(),
        }),
      } as Partial<CanvasExecutorDeps>,
    });

    const res = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "exp",
      },
      harness.deps,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    // 9 Nano Banana 1K stills + 60 seconds of video.
    assert.equal(res.job.chargedUsd, 14.5845);
  });

  it("rejects running a planner node directly", async () => {
    const harness = createHarness({
      initialCreditUsd: 20,
      nodes: [
        {
          id: "exp",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "scro:explainer", prompt: "Explain inflation", toolParams: { plannerMode: true } },
        },
      ],
    });
    const res = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "exp" },
      harness.deps,
    );
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.equal(res.code, "INVALID_INPUTS");
    assert.equal(harness.wallet.creditUsd, 20);
    assert.equal(harness.jobs.size, 0);
  });

  it("rejects style transfer until an image model is chosen", async () => {
    let called = false;
    const harness = createHarness({
      nodes: [
        {
          id: "photo",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "image", mediaUrl: "https://blob.example/photo.png" },
        },
        {
          id: "style",
          type: "model",
          position: { x: 40, y: 0 },
          data: { modelId: "scro:style-transfer", presetId: "9:16", status: "idle" },
        },
      ],
      edges: [
        { id: "e1", source: "photo", sourceHandle: "output", target: "style", targetHandle: "image" },
      ],
      overrides: {
        submitGoogleStudioImage: async () => {
          called = true;
          throw new Error("should not be called");
        },
      },
    });
    const result = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "style" },
      harness.deps,
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "INVALID_INPUTS");
      assert.match(result.error, /圖片模型/);
    }
    assert.equal(called, false);
    assert.equal(harness.jobs.size, 0);
    assert.equal(harness.wallet.creditUsd, 10);
  });

  it("runs style transfer from a character image through the chosen Google image job", async () => {
    const calls: Array<{ model: string; prompt: string; aspectRatio?: string; referenceImageUrls?: Array<string | undefined> }> = [];
    const harness = createHarness({
      nodes: [
        {
          id: "hero",
          type: "character",
          position: { x: 0, y: 0 },
          data: { characterId: "c1", mediaKind: "image", mediaUrl: "https://blob.example/hero.png" },
        },
        {
          id: "style",
          type: "model",
          position: { x: 40, y: 0 },
          data: {
            modelId: "scro:style-transfer",
            presetId: "9:16",
            status: "idle",
            toolParams: { imageModelId: "google:gemini-nano-banana-2.1" },
          },
        },
      ],
      edges: [
        { id: "e1", source: "hero", sourceHandle: "output", target: "style", targetHandle: "image" },
      ],
      overrides: {
        submitGoogleStudioImage: async (input) => {
          calls.push(input);
          return { request_id: "g-style", status: "completed", images: [{ url: "data:image/png;base64,Z29vZ2xl" }] };
        },
        submitOpenRouterImage: async () => {
          throw new Error("openrouter should not run");
        },
      },
    });
    const result = await submitCanvasNodeJob(
      { clerkUserId: "user_1", canvasId: harness.project._id.toHexString(), nodeId: "style" },
      harness.deps,
    );
    const google = findCanvasModel("google:gemini-nano-banana-2.1")!;
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.job.modelId, "google:gemini-nano-banana-2.1");
      assert.equal(result.job.provider, "google");
      assert.equal(result.job.providerModelId, "gemini-nano-banana-2.1");
      assert.equal(result.job.outputKind, "image");
      assert.equal(
        result.job.chargedUsd,
        estimateCanvasModelCostUsd(google, { referenceImages: 1 }),
      );
      assert.equal(result.job.status, "completed");
    }
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.model, "gemini-nano-banana-2.1");
    assert.equal(calls[0]?.prompt, STYLE_TRANSFER_PROMPT);
    assert.equal(calls[0]?.aspectRatio, "9:16");
    assert.deepEqual(calls[0]?.referenceImageUrls, ["https://blob.example/hero.png"]);
    const node = harness.project.nodes.find((item) => item.id === "style");
    assert.equal(node?.data.modelId, "scro:style-transfer");
    assert.match(node?.data.outputUrl ?? "", /^https:\/\/blob\.vercel-storage\.com\/canvas\/user_1\//);
  });

  it('rejects an untrusted wired sketch reference before dispatch', async () => {
    const harness = createHarness({
      nodes: [
        { id: 'ref', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: 'https://untrusted.example/ref.png' } },
        { id: 'draw', type: 'model', position: { x: 0, y: 0 }, data: {
          modelId: 'scro:sketch-to-image', status: 'idle',
          toolParams: { imageModelId: 'google:gemini-nano-banana-2.1', sketchUrl: 'https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/draw.png' },
        } },
      ],
      edges: [{ id: 'wire', source: 'ref', sourceHandle: 'output', target: 'draw', targetHandle: 'refImages' }],
    });
    const result = await submitCanvasNodeJob({ clerkUserId: 'user_1', canvasId: harness.project._id.toHexString(), nodeId: 'draw' }, harness.deps);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'INVALID_INPUTS');
    assert.equal(harness.jobs.size, 0);
    assert.equal(harness.wallet.creditUsd, 10);
  });

  it("bills the selected image model and sends the sketch before uploaded and wired appearance references", async () => {
    const base = 'https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/';
    const sketchUrl = `${base}drawing.png`;
    const referenceUrl = `${base}palette.jpg`;
    const imageModelId = 'google:gemini-nano-banana-2.1';
    const calls: Array<{ prompt: string; aspectRatio?: string; referenceImageUrls?: Array<string | undefined> }> = [];
    const harness = createHarness({
      nodes: [
        { id: 'ref', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: `${base}subject.png` } },
        { id: 'draw', type: 'model', position: { x: 0, y: 0 }, data: {
          modelId: 'scro:sketch-to-image', prompt: 'A fox in snow', presetId: '1:1', resolution: '2k', status: 'idle',
          toolParams: { imageModelId, sketchUrl, referenceUrl, styleId: 'flat-vector' },
        } },
      ],
      edges: [{ id: 'wire', source: 'ref', sourceHandle: 'output', target: 'draw', targetHandle: 'refImages' }],
      overrides: { submitGoogleStudioImage: async input => {
        calls.push(input);
        return { request_id: 'g-draw', status: 'completed', images: [{ url: 'data:image/png;base64,Z29vZ2xl' }] };
      } },
    });
    const result = await submitCanvasNodeJob({ clerkUserId: 'user_1', canvasId: harness.project._id.toHexString(), nodeId: 'draw' }, harness.deps);
    if (!result.ok) assert.fail(result.error);
    assert.equal(result.job.modelId, imageModelId);
    assert.equal(result.job.chargedUsd, estimateCanvasModelCostUsd(findCanvasModel(imageModelId)!, { resolution: '2k', referenceImages: 3 }));
    assert.deepEqual(calls[0]?.referenceImageUrls, [sketchUrl, referenceUrl, `${base}subject.png`]);
    assert.equal(calls[0]?.aspectRatio, '1:1');
    assert.match(calls[0]!.prompt, /composition/);
    assert.match(calls[0]!.prompt, /appearance/);
    assert.match(calls[0]!.prompt, /flat vector/);
    assert.match(calls[0]!.prompt, /A fox in snow/);
    assert.equal(harness.project.nodes.find(n => n.id === 'draw')?.data.modelId, 'scro:sketch-to-image');
  });

  it("queues style transfer as the chosen OpenRouter image job, then the worker sends that input", async () => {
    const calls: Array<{ model: string; prompt: string; referenceImageUrls?: Array<string | undefined> }> = [];
    const harness = createHarness({
      overrides: { enqueueCanvasNodeWorkerTask: async () => {} },
      nodes: [
        {
          id: "photo",
          type: "media",
          position: { x: 0, y: 0 },
          data: { mediaKind: "image", mediaUrl: "https://blob.example/photo.png" },
        },
        {
          id: "still",
          type: "model",
          position: { x: 20, y: 0 },
          data: {
            modelId: "ffmpeg:frame-grab",
            outputUrl: "https://blob.example/frame.png",
            outputKind: "image",
            status: "completed",
          },
        },
        {
          id: "style",
          type: "model",
          position: { x: 80, y: 0 },
          data: {
            modelId: "scro:style-transfer",
            presetId: "1:1",
            status: "idle",
            toolParams: { imageModelId: "openrouter:bytedance-seed/seedream-5-0-pro" },
          },
        },
      ],
      edges: [
        { id: "e1", source: "still", sourceHandle: "output", target: "style", targetHandle: "image" },
      ],
    });
    harness.deps.findCanvasJobById = async (jobId) => harness.jobs.get(jobId.toHexString()) ?? null;
    harness.deps.submitOpenRouterImage = async (input) => {
      calls.push(input);
      return { request_id: "or-style", status: "completed", images: [{ url: "data:image/png;base64,aGVsbG8=" }] };
    };

    const queued = await submitCanvasNodeJob(
      {
        clerkUserId: "user_1",
        canvasId: harness.project._id.toHexString(),
        nodeId: "style",
        queueToWorker: true,
      },
      harness.deps,
    );
    assert.equal(queued.ok, true);
    if (!queued.ok) return;
    assert.equal(calls.length, 0);
    assert.equal(queued.job.modelId, "openrouter:bytedance-seed/seedream-5-0-pro");
    assert.equal(queued.job.provider, "openrouter");
    assert.equal(queued.job.status, "queued");
    assert.equal(queued.job.inputSnapshot.prompt, STYLE_TRANSFER_PROMPT);
    assert.deepEqual(queued.job.inputSnapshot.refImages, ["https://blob.example/frame.png"]);
    const seedream = findCanvasModel("openrouter:bytedance-seed/seedream-5-0-pro")!;
    assert.equal(queued.job.chargedUsd, estimateCanvasModelCostUsd(seedream, { referenceImages: 1 }));

    // Web after() and the CPU worker can both observe the same queued job.
    let claimed = false;
    const deps = { ...harness.deps, claimCanvasDispatch: async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    } };
    const [settled] = await Promise.all([
      dispatchQueuedCanvasJobById(queued.job._id, deps),
      dispatchQueuedCanvasJobById(queued.job._id, deps),
    ]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.model, "bytedance-seed/seedream-5-0-pro");
    assert.equal(calls[0]?.prompt, STYLE_TRANSFER_PROMPT);
    assert.deepEqual(calls[0]?.referenceImageUrls, ["https://blob.example/frame.png"]);
    assert.equal(settled?.status, "completed");
    assert.equal(harness.project.nodes.find((item) => item.id === "style")?.data.modelId, "scro:style-transfer");
    assert.match(
      harness.project.nodes.find((item) => item.id === "style")?.data.outputUrl ?? "",
      /^https:\/\/blob\.vercel-storage\.com\/canvas\/user_1\//,
    );
  });

  for (const [modelId, outputKind] of [
    ["mentalok:sam-3-1-video", "video"],
    ["mentalok:sam31-vid", "video"],
    ["mentalok:sam-3-1", "image"],
    ["mentalok:birefnet", "image"],
  ] as const) {
    it(`gives segmentation job ${modelId} 60 minutes before timing out`, () => {
      const createdAt = new Date("2026-11-26T00:00:00.000Z");
      for (const status of ["queued", "running"] as const) {
        const job = { status, modelId, outputKind, provider: "mentalok" as const, createdAt };
        assert.equal(isCanvasJobTimedOut(job, createdAt.getTime() + 30 * 60 * 1000), false);
        assert.equal(isCanvasJobTimedOut(job, createdAt.getTime() + 60 * 60 * 1000 - 1), false);
        assert.equal(isCanvasJobTimedOut(job, createdAt.getTime() + 60 * 60 * 1000), true);
      }
      assert.equal(
        isCanvasJobTimedOut(
          { status: "completed", modelId, outputKind, provider: "mentalok", createdAt },
          createdAt.getTime() + 60 * 60 * 1000,
        ),
        false,
      );
    });
  }

  for (const state of ['pending', 'expired', 'healthy', 'failed', 'starting'] as const) {
    it(`checks the dedicated Sequence worker lease: ${state}`, async () => {
      const h = createHarness({ nodes: [{ id: 'seq', type: 'model', position: { x: 0, y: 0 }, data: {} }] });
      const now = Date.now();
      h.deps.now = () => new Date(now);
      const createdAt = new Date(now - (state === 'starting' ? 1000 : state === 'healthy' ? 1900000 : 180000));
      const job: CanvasJob = { _id: new ObjectId(), canvasId: h.project._id, clerkUserId: 'user_1', nodeId: 'seq',
        modelId: 'ffmpeg:sequence', providerModelId: 'sequence', provider: 'ffmpeg', status: 'queued',
        outputKind: 'video', chargedUsd: 0, inputSnapshot: {}, createdAt, updatedAt: createdAt };
      const id = job._id.toHexString();
      h.jobs.set(id, job);
      h.project.nodes[0].data.lastJobId = id;
      h.deps.findSequenceTask = async () => state === 'starting' ? null :
        state === 'healthy' || state === 'expired' ? { status: 'in_progress', lockedUntil: new Date(now + (state === 'healthy' ? 60000 : -1000)) } : { status: state };
      const result = await pollCanvasJobs({ canvasId: String(job.canvasId), clerkUserId: 'user_1', jobIds: [id] }, h.deps);
      assert.equal(result.jobs[0].status, state === 'healthy' || state === 'starting' ? 'queued' : 'failed');
      assert.equal(h.refundCalls.length, 0);
    });
  }

  it('never resubmits a lost dispatch; reconciles a late receipt before expiry', async () => {
    const h = createHarness({ nodes: [{ id: 'clip', type: 'model', position: { x: 0, y: 0 }, data: {} }] });
    const job: CanvasJob = { _id: new ObjectId(), canvasId: h.project._id, clerkUserId: 'user_1', nodeId: 'clip',
      modelId: 'argolink:kling-4.5-preview', providerModelId: 'kling-4.5-preview', provider: 'argolink',
      status: 'running', dispatchPhase: 'dispatching', outputKind: 'video', chargedUsd: 1, inputSnapshot: {},
      createdAt: new Date(0), updatedAt: new Date(0) };
    const id = String(job._id);
    h.jobs.set(id, job);
    h.project.nodes[0].data.lastJobId = id;
    const request = { canvasId: String(job.canvasId), clerkUserId: job.clerkUserId, jobIds: [id] };
    h.deps.findCanvasJobById = async () => ({ ...job, dispatchPhase: 'accepted', externalJobId: 'late' });
    h.deps.fetchArgolinkCanvasVideo = async () => ({ request_id: 'late', status: 'completed', video: { url: 'https://cdn.example/done.mp4' } });
    assert.equal((await pollCanvasJobs(request, h.deps)).jobs[0].status, 'completed');
    assert.equal(h.refundCalls.length, 0);
  });

  for (const remoteStatus of ['completed', 'in_progress', 'unreachable', 'storage-unavailable'] as const) {
    it(`checks overdue jobs with the provider before timing out: ${remoteStatus}`, async () => {
      let polls = 0;
      const h = createHarness({ nodes: [{ id: 'clip', type: 'model', position: { x: 0, y: 0 }, data: {} }] });
      const job: CanvasJob = {
        _id: new ObjectId(), canvasId: h.project._id, clerkUserId: 'user_1', nodeId: 'clip',
        modelId: 'argolink:kling-4.5-preview', providerModelId: 'kling-4.5-preview', provider: 'argolink', status: 'running',
        outputKind: 'video', chargedUsd: 1, inputSnapshot: {},
        externalJobId: 'remote', statusUrl: 'https://argolink.io/v1/videos/remote',
        createdAt: new Date('2026-11-19T00:00:00Z'), updatedAt: new Date('2026-11-19T00:00:00Z'),
      };
      h.jobs.set(job._id.toHexString(), job);
      h.project.nodes[0].data.lastJobId = job._id.toHexString();
      if (remoteStatus === 'storage-unavailable') h.deps.persistMedia = async () => { throw new Error('Blob 503'); };
      h.deps.fetchArgolinkCanvasVideo = async () => {
        polls++;
        if (remoteStatus === 'unreachable') throw new Error('temporary network failure');
        const status = remoteStatus === 'storage-unavailable' ? 'completed' : remoteStatus;
        return { request_id: 'remote', status, ...(status === 'completed' ? { video: { url: 'https://cdn.example/done.mp4' } } : {}) };
      };
      const result = await pollCanvasJobs({ canvasId: h.project._id.toHexString(), clerkUserId: 'user_1', jobIds: [job._id.toHexString()] }, h.deps);
      assert.equal(polls, 1);
      assert.equal(result.jobs[0].status, remoteStatus === 'completed' ? 'completed' : remoteStatus === 'storage-unavailable' ? 'running' : 'failed');
      assert.equal(h.refundCalls.length, remoteStatus === 'completed' || remoteStatus === 'storage-unavailable' ? 0 : 1);
      assert.equal(h.persistedCalls.length, remoteStatus === 'completed' ? 1 : 0);
    });
  }

  it("times out stuck async jobs past their provider window and ignores completed ones", () => {
    const start = new Date("2026-11-26T00:00:00.000Z");
    assert.equal(
      isCanvasJobTimedOut(
        { status: "running", outputKind: "image", provider: "openrouter", createdAt: start },
        start.getTime() + CANVAS_IMAGE_JOB_TIMEOUT_MS - 1,
      ),
      false,
    );
    assert.equal(
      isCanvasJobTimedOut(
        { status: "running", outputKind: "image", provider: "openrouter", createdAt: start },
        start.getTime() + CANVAS_IMAGE_JOB_TIMEOUT_MS,
      ),
      true,
    );
    assert.equal(
      isCanvasJobTimedOut(
        { status: "running", outputKind: "video", provider: "openrouter", createdAt: start },
        start.getTime() + CANVAS_ASYNC_JOB_TIMEOUT_MS - 1,
      ),
      false,
    );
    assert.equal(
      isCanvasJobTimedOut(
        { status: "running", outputKind: "video", provider: "openrouter", createdAt: start },
        start.getTime() + CANVAS_ASYNC_JOB_TIMEOUT_MS,
      ),
      true,
    );
    assert.equal(
      isCanvasJobTimedOut(
        { status: "completed", outputKind: "video", provider: "openrouter", createdAt: start },
        start.getTime() + CANVAS_ASYNC_JOB_TIMEOUT_MS * 2,
      ),
      false,
    );
  });
});
