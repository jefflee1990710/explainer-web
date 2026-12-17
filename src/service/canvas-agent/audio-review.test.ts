import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { buildAudioReviewTools } from './audio-review';
import { createWorkingGraph } from './working-graph';

const url = 'https://x.public.blob.vercel-storage.com/media';
const options = { toolCallId: 'test', messages: [], context: {} };
function fixture(video = false) {
  return createWorkingGraph({ nodes: [{ id: 'clip', type: 'media', position: { x: 0, y: 0 },
    data: { mediaKind: video ? 'video' : 'audio', mediaUrl: url } }], edges: [], catalog: [], assets: [] });
}

function synthetic(video: boolean) {
  return execFileSync(resolveFfmpegBinary(), ['-v', 'error', '-f', 'lavfi', '-i',
    'sine=frequency=440:duration=4,volume=0:enable=between(t\\,2\\,3)', ...(video ? [
      '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=12:duration=4', '-c:v', 'mpeg4', '-c:a', 'aac',
      '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4',
    ] : ['-f', 'wav']), 'pipe:1']);
}

test('rejects out-of-scope, invalid intervals and untrusted URLs before download', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null));
  const graph = fixture();
  const run = buildAudioReviewTools(graph).analyze_audio.execute!;
  graph.userMessage = '[Context]\n- node other [node:clip]\n\nReview';
  assert.match(JSON.stringify(await run({ nodeId: 'clip' }, options)), /scope/);
  graph.userMessage = '[node:clip]';
  for (const range of [{ startSec: 2 }, { startSec: 1, endSec: 122 }]) {
    assert.match(JSON.stringify(await run({ nodeId: 'clip', ...range }, options)), /120s/);
  }
  graph.nodes[0]!.data.mediaUrl = 'http://localhost/audio';
  await run({ nodeId: 'clip' }, options);
  assert.equal(request.mock.callCount(), 0);
});

test('rejects oversized input and playlists and shares the attempt budget across rebuilds', async t => {
  const graph = fixture();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1
    ? new Response('x', { headers: { 'content-length': String(32 * 1024 * 1024 + 1) } })
    : new Response('#EXTM3U\n#EXTINF:1,\nfile:///invalid\n'));
  const run = () => buildAudioReviewTools(graph).analyze_audio.execute!({ nodeId: 'clip' }, options);
  assert.match(JSON.stringify(await run()), /32 MiB/);
  assert.match(JSON.stringify(await run()), /Cannot review/);
  assert.match(JSON.stringify(await run()), /limit reached/);
  assert.equal(calls, 2);
});

for (const video of [false, true]) test(`measures ${video ? 'MP4' : 'WAV'} and limits Gemini to a bounded preview`, async t => {
  const previous = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'fake';
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = previous;
  });
  const bytes = synthetic(video);
  const graph = fixture(video);
  let body = '';
  const request = t.mock.method(globalThis, 'fetch', async (input: unknown, init?: RequestInit) => {
    if (String(input) === url) return new Response(new Uint8Array(bytes));
    body = String(init?.body);
    if (!video) return new Response(null, { status: 503 });
    const text = JSON.stringify({ speechRate: 'No speech', musicMasking: 'No dialogue', mood: 'Steady tone at 1s', avSync: 'No visual cue' });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
  });
  const result = await buildAudioReviewTools(graph).analyze_audio.execute!({ nodeId: 'clip', startSec: 1, endSec: 3.8 }, options);
  assert.ok('loudness' in result, JSON.stringify(result));
  assert.ok(Math.abs(result.loudness.truePeakDbtp! + 18) < 2);
  assert.ok(result.loudness.integratedLufs! < -15);
  assert.equal(result.pauses.count, 1);
  assert.ok(Math.abs(result.pauses.firstIntervals[0]!.startSec - 2) < 0.1);
  assert.ok(Math.abs(result.pauses.firstIntervals[0]!.endSec - 3) < 0.1);
  assert.ok(body.includes(video ? 'video/mp4' : 'audio/mpeg'));
  assert.ok(!body.includes(url));
  assert.equal(result.estimates.mood, video ? 'Steady tone at 1s' : null);
  assert.equal(request.mock.calls[0]!.arguments[1]?.redirect, 'error');
  assert.deepEqual(graph.ops, []);
});
