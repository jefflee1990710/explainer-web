import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { buildMediaReviewTools } from './media-review';
import { canvasAgentModel } from './model';
import { createWorkingGraph } from './working-graph';

const options = { toolCallId: 'test', messages: [], context: {} };
const host = 'https://test.public.blob.vercel-storage.com/';
async function clip(color: string) {
  const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), ['-v', 'error', '-f', 'lavfi', '-i',
    `color=${color}:size=96x64:rate=20:duration=3`, '-c:v', 'mpeg4', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], { encoding: 'buffer' });
  return stdout;
}
function fixture(request?: typeof fetch) {
  const graph = createWorkingGraph({ nodes: ['red', 'blue', 'still'].map(id => ({
    id, type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: id === 'still' ? 'image' : 'video', mediaUrl: host + id },
  })), edges: [], catalog: [], assets: [] });
  const calls: string[] = [], bodies: string[] = [];
  const model = canvasAgentModel({ apiKey: 'fake', fetch: async (_, init) => {
    bodies.push(String(init?.body));
    return Response.json({ id: 'resp_test', created_at: 0, model: 'gpt-6.3-astra', output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Visible evidence.', annotations: [] }] }] });
  } });
  const tools = buildMediaReviewTools(graph, { model: () => model, fetch: async (url, init) => {
    assert.equal(init?.redirect, 'error');
    calls.push(String(url));
    if (request) return request(url, init);
    const name = String(url).slice(host.length);
    const bytes = name === 'still' ? await sharp({ create: { width: 10, height: 10, channels: 3, background: 'green' } }).png().toBuffer() : await clip(name);
    return new Response(new Uint8Array(bytes));
  } });
  return { tools, graph, calls, bodies };
}
function images(body: string) {
  return Array.from(body.matchAll(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/g), m => Buffer.from(m[1], 'base64'));
}

test('streams a >32 MiB MP4 and sends a real private sheet in requested order', async () => {
  const { tools, bodies } = fixture(async () => {
    // Valid free-space atom pads the synthetic MP4 without generating expensive frames.
    const padding = new Uint8Array(32 * 1024 * 1024);
    new DataView(padding.buffer).setUint32(0, padding.length);
    padding.set(Buffer.from('free'), 4);
    return new Response(new Blob([new Uint8Array(await clip('red')), padding]).stream());
  });
  const result = await tools.extract_video_frames.execute!({ nodeId: 'red', timesSec: [2, 0.5] }, options);
  assert.match(JSON.stringify(result), /Visible evidence/);
  assert.doesNotMatch(JSON.stringify(result), /base64|https:/);
  assert.match(bodies[0], /2, 0.5/);
  const [sheet] = images(bodies[0]);
  const { width, height } = await sharp(sheet).metadata();
  assert.deepEqual([width, height], [960, 480]);
});

test('compares independent video sheets, evaluates against a still, and requests timestamped prompts', async () => {
  const { tools, bodies, graph } = fixture();
  const pair = { nodeId: 'red', referenceNodeId: 'blue', startSec: 1, endSec: 2 };
  await tools.compare_media.execute!(pair, options);
  const [a, b] = images(bodies[0]);
  assert.notDeepEqual(a, b);
  assert.match(bodies[0], /1, 1.19/);
  await tools.evaluate_generation.execute!({ nodeId: 'red', referenceNodeId: 'still', goal: 'Keep the green bottle' }, options);
  assert.equal(images(bodies[1]).length, 2);
  assert.match(bodies[1], /Keep the green bottle/);
  await tools.analyze_reference_video.execute!({ nodeId: 'blue' }, options);
  assert.match(bodies[2], /shot breakdown.*timestamps.*motion prompt/);
  assert.ok(bodies.every(body => !body.includes(host)));
  assert.deepEqual(graph.ops, []);
});

test('scope, time, ready media and byte limits fail closed and attempts survive rebuilds', async () => {
  const { calls, graph, tools, bodies } = fixture(async () => new Response('small', { headers: { 'content-length': String(128 * 1024 * 1024 + 1) } }));
  graph.userMessage = '[node:red]';
  await tools.compare_media.execute!({ nodeId: 'red', referenceNodeId: 'blue' }, options);
  for (const args of [{ timesSec: [0, 0] }, { timesSec: [-1] }, { startSec: 0 }, { startSec: 0, endSec: 121 }, { timesSec: [0], startSec: 0, endSec: 2 }]) {
    await tools.extract_video_frames.execute!({ nodeId: 'red', ...args }, options);
  }
  graph.nodes[0].data.mediaUrl = 'https://example.org/clip';
  await tools.extract_video_frames.execute!({ nodeId: 'red' }, options);
  assert.deepEqual(calls, []);
  graph.nodes[0].data.mediaUrl = host + 'red';
  for (let i = 0; i < 4; i++) assert.match(JSON.stringify(await tools.extract_video_frames.execute!({ nodeId: 'red' }, options)), /128 MiB/);
  const rebuilt = buildMediaReviewTools(graph, { fetch: async () => { throw Error('unexpected'); } });
  assert.match(JSON.stringify(await rebuilt.analyze_reference_video.execute!({ nodeId: 'red' }, options)), /limit reached/);
  assert.equal(calls.length, 4);
  assert.deepEqual(bodies, []);
});
