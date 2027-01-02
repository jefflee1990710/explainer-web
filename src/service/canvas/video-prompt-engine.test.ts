import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { canvasAgentModel } from '../canvas-agent/model';
import { findCanvasModel } from './catalog/model-catalog';
import { modelPromptSkill } from './model-prompt-skill';
import { enhanceVideoPrompt, reconcilePixelPrompt } from './video-prompt-engine';

const spec = findCanvasModel('higgsfield:kling-video/v4.5-preview')!;
const input = { mode: 'enhance', spec, prompt: '她說「慢慢來。」', durationSeconds: 6 } as const;
const start = 'https://test.public.blob.vercel-storage.com/start';
const end = `${start}-end`;

// Exercise the real Responses serializer with a local transport only.
function fixture(text = '  她微笑著說「慢慢來。」  ', status = 200) {
  const requests: string[] = [];
  const calls: string[] = [];
  const model = canvasAgentModel({ apiKey: 'fake', fetch: async (_, init) => {
    requests.push(String(init?.body));
    if (status !== 200) return new Response('Unavailable', { status });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
  } });
  const media: typeof fetch = async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.redirect, 'error');
    assert.ok(init?.signal);
    const background = String(url) === start ? 'red' : 'blue';
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background } }).png().toBuffer();
    return new Response(new Uint8Array(bytes));
  };
  return { requests, calls, deps: { model: () => model, fetch: media } };
}

test('uses Gemini without tools and grounds director beats in ordered first and last pixels', async () => {
  const { requests, calls, deps } = fixture();
  assert.equal(await enhanceVideoPrompt({ ...input, mode: 'director', startImageUrl: start, endImageUrl: end, aspectRatio: '9:16' }, deps), '她微笑著說「慢慢來。」');
  assert.deepEqual(calls, [start, end]);
  assert.equal(requests.length, 1);
  const body = JSON.parse(requests[0]);
  assert.equal(body.tools?.length ?? 0, 0);
  assert.equal(body.generationConfig.maxOutputTokens, 2400);
  assert.ok(!requests[0].includes(start));
  const content = body.contents.at(-1).parts;
  assert.equal(content.length, 5);
  assert.match(content[1].text, /first frame/i);
  assert.match(content[3].text, /last frame/i);
  assert.equal(content[2].inlineData.mimeType, 'image/jpeg');
  assert.notEqual(content[2].inlineData.data, content[4].inlineData.data);
  const system = body.systemInstruction.parts[0].text;
  assert.ok(system.includes(modelPromptSkill(spec.id)!));
  assert.match(system, /timed beats/i);
  assert.match(system, /6s/);
  assert.match(system, /aspect ratio: match first frame/i);
  assert.ok(content[0].text.includes(input.prompt));
});

test('distinct modes preserve dialogue and never borrow a related model guide', async () => {
  const { requests, deps } = fixture();
  const seed = findCanvasModel('openrouter:bytedance/seedance-2.5-flash')!;
  for (const mode of ['enhance', 'cinematic'] as const) {
    await enhanceVideoPrompt({ ...input, spec: seed, mode, referenceImageCount: 2, hasAudio: true }, deps);
  }
  const systems = requests.map(request => JSON.parse(request).systemInstruction.parts[0].text);
  assert.match(systems[0], /fill gaps/i);
  assert.match(systems[1], /lens.*light.*camera/i);
  for (const system of systems) {
    assert.match(system, /dialogue verbatim/i);
    assert.match(system, /never invent speech/i);
    assert.match(system, /refImages: 2/);
    assert.ok(!system.includes(modelPromptSkill('openrouter:bytedance/seedance-2.5')!));
  }
});

test('rejects conflicting settings and unsafe frames before inference', async () => {
  const { calls, requests, deps } = fixture();
  for (const change of [{ endImageUrl: end }, { durationSeconds: 46 }, { startImageUrl: start, hasAudio: true },
    { prompt: ' ' }, { startImageUrl: 'https://example.org/test' }, { startImageUrl: start, endImageUrl: 'file:///test' }]) {
    await assert.rejects(enhanceVideoPrompt({ ...input, ...change }, deps));
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(requests, []);
});

test('invalid or oversized frames, empty or excessive text and provider failures never silently fall back', async () => {
  const { requests, deps } = fixture();
  for (const size of ['1', '8388609']) {
    await assert.rejects(enhanceVideoPrompt({ ...input, startImageUrl: start }, { ...deps,
      fetch: async () => new Response('x', { headers: { 'content-length': size } }),
    }));
  }
  assert.equal(requests.length, 0);
  for (const mock of [fixture('  '), fixture('x'.repeat(12001)), fixture('', 503)]) {
    await assert.rejects(enhanceVideoPrompt(input, mock.deps));
    assert.equal(mock.requests.length, 1);
  }
});

test('8-bit reconciliation keeps structure and falls back to the original', async () => {
  const prompt = '10-second story.\n\nSTART FRAME: 遠景\n\nSHOTS:\nSHOT 1 (0:00-0:10) 走路\n\nSTYLE: pixels';
  const job = { prompt, startImageUrl: start, endImageUrl: end };
  const good = fixture('Header\n\nSTART FRAME: Wide\n\nSHOTS:\nSHOT 1 (0:00-0:10) Walks\n\nSTYLE: 3D');
  assert.equal(await reconcilePixelPrompt(job, good.deps), '10-second story.\n\nSTART FRAME: Wide\n\nSHOTS:\nSHOT 1 (0:00-0:10) Walks\n\nSTYLE: pixels');
  assert.deepEqual(good.calls, [start, end]);
  for (const bad of [fixture(prompt.replace('0:10', '0:09')), fixture('nope'), fixture('', 503)]) {
    assert.equal(await reconcilePixelPrompt(job, bad.deps), prompt);
  }
});
