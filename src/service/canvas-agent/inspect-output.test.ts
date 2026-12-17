import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { CanvasNodeData } from '@/model/canvas';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { createWorkingGraph } from './working-graph';
import { inspectOutputTools } from './inspect-output';
import { canvasAgentModel } from './model';

const url = 'https://test.public.blob.vercel-storage.com/output';
test('QA stays within the explicit node selection, including references', async () => {
  const { graph, execute, calls } = fixture();
  graph.userMessage = '[node:out] review';
  for (const input of [{nodeId:'ref'}, {nodeId:'out', referenceNodeIds:['ref']}]) {
    assert.match(JSON.stringify(await execute(input, options)), /scope/i);
  }
  assert.deepEqual(calls, []);
  assert.match(JSON.stringify(await execute({nodeId:'out'}, options)), /Red differs/);
});

test('long media requires a bounded interval, sampled at absolute times within it', async () => {
  const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), ['-v','error','-f','lavfi','-i','testsrc2=size=64x48:rate=5:duration=160','-c:v','mpeg4','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'], {encoding:'buffer'});
  const { execute, requests, calls } = fixture({outputKind:'video'}, async () => new Response(new Uint8Array(stdout)));
  for (const range of [{startSec:7}, {startSec:8,endSec:7}, {startSec:0,endSec:150}]) {
    await execute({nodeId:'out', ...range}, options);
  }
  assert.deepEqual(calls, []);
  assert.match(JSON.stringify(await execute({nodeId:'out'}, options)), /startSec/);
  assert.equal(requests.length, 0);
  const result = await execute({nodeId:'out',startSec:130,endSec:140}, options);
  assert.ok('sampledSeconds' in result);
  assert.deepEqual(result.sampledSeconds, [130,135,139]);
  assert.match(requests[0], /139s/);
});

test('continuity analysis compares nine timestamped samples without requesting execution', async () => {
  const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), ['-v','error','-f','lavfi','-i','testsrc2=size=64x48:rate=10:duration=12','-c:v','mpeg4','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'], {encoding:'buffer'});
  const { execute, requests, graph } = fixture({ outputKind: 'video' }, async () => new Response(new Uint8Array(stdout)));
  graph.userMessage = '[node:out] check style';
  const result = await execute({ nodeId: 'out', continuity: true, startSec: 1, endSec: 11 }, options);
  assert.ok('sampledSeconds' in result);
  assert.equal(result.sampledSeconds?.length, 9);
  assert.match(requests[0], /before\/after timestamps/);
  assert.match(requests[0], /10\.5s/);
  assert.deepEqual(graph.ops, []);
  assert.equal(graph.executionRequest, undefined);
});

const options = { toolCallId: 'test', messages: [], context: {} };
function fixture(data: CanvasNodeData = {}, media?: typeof fetch) {
  const graph = createWorkingGraph({ nodes: [
    { id: 'out', type: 'model', position: { x: 0, y: 0 }, data: { status: 'completed', outputKind: 'image', outputUrl: url, ...data } },
    { id: 'ref', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: `${url}-ref` } },
  ], edges: [], catalog: [], assets: [] });
  const requests: string[] = [];
  const calls: string[] = [];
  const model = canvasAgentModel({ apiKey: 'fake', fetch: async (_, init) => {
    requests.push(String(init?.body));
    return Response.json({ id: 'resp_test', created_at: 0, model: 'gpt-6.3-astra', output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{type: 'output_text', text: 'Red differs from blue.', annotations: []}] }] });
  } });
  const tools = inspectOutputTools(graph, { model: () => model, fetch: async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.redirect, 'error');
    if (media) return media(input, init);
    const background = String(input) === url ? 'red' : 'blue';
    const bytes = await sharp({ create: { width: 20, height: 20, channels: 3, background } }).png().toBuffer();
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } });
  } });
  return { graph, requests, calls, execute: tools.inspect_output.execute! };
}

test('ArgoLink Responses receives distinct output and reference pixels as user image parts', async () => {
  const { execute, calls, requests, graph } = fixture();
  const result = await execute({ nodeId: 'out', referenceNodeIds: ['ref'] }, options);
  assert.match(JSON.stringify(result), /Red differs/);
  assert.deepEqual(calls, [url, `${url}-ref`]);
  assert.ok(!requests[0].includes(url));
  const images = [...requests[0].matchAll(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/g)];
  assert.equal(images.length, 2);
  assert.notEqual(images[0][1], images[1][1]);
  assert.equal(JSON.parse(requests[0]).input.at(-1).content.filter((p: {type: string}) => p.type === 'input_image').length, 2);
  assert.deepEqual(graph.ops, []);
});

test('failed and active jobs never inspect old pixels or disclose provider errors', async () => {
  for (const status of ['failed', 'running'] as const) {
    const { execute, calls, graph } = fixture({ status, lastError: '429 secret' });
    const answer = JSON.stringify(await execute({ nodeId: 'out' }, options));
    assert.match(answer, status === 'failed' ? /Rate limited/ : /Wait/);
    assert.doesNotMatch(answer, /secret/);
    assert.match(answer, /out/);
    assert.equal(graph.executionRequest, undefined);
    assert.deepEqual(calls, []);
  }
});

test('rejects missing references, stale outputs, untrusted URLs and over-budget input before fetch', async () => {
  for (const data of [{ outputUrl: 'https://example.org/x' }, { staleOutputUrl: url }, { outputKind: 'audio' } as const]) {
    const { execute, calls } = fixture(data);
    await execute({ nodeId: 'out' }, options);
    assert.deepEqual(calls, []);
  }
  const { execute, calls } = fixture();
  await execute({ nodeId: 'out', referenceNodeIds: ['missing'] }, options);
  await execute({ nodeId: 'out', referenceNodeIds: ['ref', 'ref', 'ref'] }, options);
  await execute({ nodeId: 'out', ...{ url } }, options);
  assert.deepEqual(calls, []);
});

test('resolves only library references on this graph and caps vision calls across tool rebuilds', async () => {
  const { execute, graph, requests, calls } = fixture();
  graph.assets = [{ id: 'photo', name: 'Photo', url: `${url}-photo`, mediaKind: 'image', source: 'product', createdAt: '' }];
  await execute({ nodeId: 'out', referenceAssetIds: ['unknown'] }, options);
  assert.deepEqual(calls, []);
  await execute({ nodeId: 'out', referenceAssetIds: ['photo'] }, options);
  assert.deepEqual(calls, [url, `${url}-photo`]);
  await execute({ nodeId: 'out' }, options);
  const rebuilt = inspectOutputTools(graph, { fetch: async () => { throw new Error('Unexpected fetch'); } });
  assert.match(JSON.stringify(await rebuilt.inspect_output.execute!({ nodeId: 'out' }, options)), /limit reached/);
  assert.equal(requests.length, 2);
});

test('rejects excessive declared length without sending a model request', async () => {
  const { execute, requests } = fixture({}, async () => new Response('x', { headers: { 'content-length': '999999999', 'content-type': 'image/jpeg' } }));
  assert.match(JSON.stringify(await execute({nodeId:'out'}, options)), /limit/i);
  assert.deepEqual(requests, []);
});

test('samples three real frames from a local video without relying on graph duration', async () => {
  const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=10:duration=2', '-c:v', 'mpeg4', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], { encoding: 'buffer' });
  const { execute, requests } = fixture({ outputKind: 'video' }, async () => new Response(new Uint8Array(stdout), { headers: { 'content-type': 'video/mp4' } }));
  const result = await execute({ nodeId: 'out' }, options);
  assert.match(JSON.stringify(result), /Red differs/);
  assert.equal(requests[0].match(/data:image\/jpeg;base64/g)?.length, 3);
});
