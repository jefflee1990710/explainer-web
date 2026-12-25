import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import sharp from 'sharp';
import { MOTION_INPUT_TOKEN_LIMIT, MOTION_OUTPUT_TOKEN_LIMIT } from '../../catalog/motion-models';
import { generateMotionScene } from './astra';

const input = { modelId: 'scro:svg-image', width: 1280, height: 720, duration: 5, prompt: 'Draw a dot', params: {}, images: [] };
const still = { width: 1280, height: 720, background: 'transparent', elements: [{ id: 'dot', type: 'circle' as const, x: 64, y: 80, r: 12 }] };
const video = { ...still, elements: [{ ...still.elements[0], keyframes: [{ time: 0, x: 64 }, { time: 3, x: 400 }] }] };

// Mock the transport, keeping ArgoLink's actual request construction and response parsing.
function transport(t: TestContext, scene: unknown, usage = { prompt_tokens: 4000, completion_tokens: 500 }) {
  const old = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = 'mock';
  t.after(() => { if (old === undefined) delete process.env.ARGOLINK_API_KEY; else process.env.ARGOLINK_API_KEY = old; });
  return t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://argolink.io/v1/chat/completions');
    assert.equal(init.method, 'POST');
    return Response.json({ choices: [{ message: { content: JSON.stringify(scene) } }], usage });
  });
}

test('one capped Astra call sends only catalog controls and the validated previous scene', async t => {
  const request = transport(t, still);
  assert.deepEqual(await generateMotionScene({ ...input, previous: still, params: { motionEdit: 'keep dot', secret: 'not-for-model' } }), still);
  assert.equal(request.mock.callCount(), 1);
  const body = JSON.parse(String(request.mock.calls[0].arguments[1]?.body));
  assert.equal(body.model, 'gpt-6.3-astra');
  assert.equal(body.max_completion_tokens, MOTION_OUTPUT_TOKEN_LIMIT);
  const prompt = body.messages[0].content;
  assert.match(prompt, /keep dot/);
  assert.match(prompt, /"id":"dot"/);
  assert.doesNotMatch(prompt, /not-for-model/);
});

test('HyperFrames reel prompt includes tempo while standard mode retains existing direction', async t => {
  const request=transport(t,video);
  await generateMotionScene({...input,modelId:'scro:hyperframes',params:{motionMode:'reel',motionBpm:97,motionFps:60}});
  const prompt=JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).messages[0].content;
  assert.match(prompt,/Motion Reel direction/);assert.match(prompt,/97 BPM/);assert.match(prompt,/60 fps/);
  await generateMotionScene({...input,modelId:'scro:hyperframes'});
  const standard=JSON.parse(String(request.mock.calls[1].arguments[1]?.body)).messages[0].content;
  assert.doesNotMatch(standard,/Motion Reel direction/);
});

test('UI overlay reference is a bounded canvas-aligned data URL', async t => {
  const request = transport(t, video);
  const image = await sharp({ create: { width: 1600, height: 900, channels: 3, background: 'red' } }).png().toBuffer();
  assert.deepEqual(await generateMotionScene({ ...input, modelId: 'scro:ui-animation', images: [image] }), video);
  const content = JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).messages[0].content;
  assert.match(content[0].text, /click/i);
  const url = content[1].image_url.url;
  assert.match(url, /^data:image\/jpeg;base64,/);
  const { width, height } = await sharp(Buffer.from(url.split(',')[1], 'base64')).metadata();
  assert.ok(width <= 768 && width / height === 16 / 9);
});

test('over-budget text, invalid or excess references fail before provider submission', async t => {
  const request = transport(t, still);
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } }).png().toBuffer();
  await assert.rejects(generateMotionScene({ ...input, prompt: '圖'.repeat(6000) }), /token/i);
  await assert.rejects(generateMotionScene({ ...input, prompt: 'x'.repeat(12000), images: [image, image] }), /token/i);
  await assert.rejects(generateMotionScene({ ...input, images: [image, image, image] }));
  await assert.rejects(generateMotionScene({ ...input, images: [Buffer.from('<svg/>')] }));
  await assert.rejects(generateMotionScene({ ...input, modelId: 'scro:ui-animation' }));
  assert.equal(request.mock.callCount(), 0);
});

for (const [name, response, usage] of [
  ['wrong dimensions', { ...still, width: 500 }], ['unsafe fields', { ...still, script: 'bad' }],
  ['empty scene', { ...still, elements: [] }], ['input overrun', still, { prompt_tokens: MOTION_INPUT_TOKEN_LIMIT + 1, completion_tokens: 100 }],
  ['output overrun', still, { prompt_tokens: 100, completion_tokens: MOTION_OUTPUT_TOKEN_LIMIT + 1 }],
] as const) {
  test(`rejects ${name} without retry`, async t => {
    const request = transport(t, response, usage);
    await assert.rejects(generateMotionScene(input));
    assert.equal(request.mock.callCount(), 1);
  });
}

test('requires motion within the requested video duration', async t => {
  transport(t, video);
  await assert.rejects(generateMotionScene({ ...input, modelId: 'scro:svg-animation', duration: 2 }));
});
