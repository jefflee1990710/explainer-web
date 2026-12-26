import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import sharp from 'sharp';
import { MOTION_INPUT_TOKEN_LIMIT, MOTION_OUTPUT_TOKEN_LIMIT } from '../../catalog/motion-models';
import { generateMotionScene } from './generate-scene';

const input = { modelId: 'scro:svg-image', width: 1280, height: 720, duration: 5, prompt: 'Draw a dot', params: {}, images: [] };
const still = { width: 1280, height: 720, background: 'transparent', elements: [{ id: 'dot', type: 'circle' as const, x: 64, y: 80, r: 12 }] };
const video = { ...still, elements: [{ ...still.elements[0], keyframes: [{ time: 0, x: 64 }, { time: 3, x: 400 }] }] };

// Exercise real SDK serialization, including inline image parts and reasoning usage.
function transport(t: TestContext, scene: unknown, usage = { prompt_tokens: 4000, completion_tokens: 500 }) {
  const old = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'mock';
  t.after(() => { if (old === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; else process.env.GOOGLE_GENERATIVE_AI_API_KEY = old; });
  return t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.match(String(url), /gemini-3\.8-flash:generateContent/);
    assert.equal(init.method, 'POST');
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: JSON.stringify(scene) }] } }],
      usageMetadata: { promptTokenCount: usage.prompt_tokens, candidatesTokenCount: usage.completion_tokens, totalTokenCount: usage.prompt_tokens + usage.completion_tokens } });
  });
}

test('a valid animation beyond the old 8192-token cap is accepted without a second call', async t => {
  const request = transport(t, video, { prompt_tokens: 1500, completion_tokens: 9200 });
  assert.deepEqual(await generateMotionScene({ ...input, modelId: 'scro:svg-animation' }), video);
  assert.equal(request.mock.callCount(), 1);
});

test('one capped Assistant call sends only catalog controls and the validated previous scene', async t => {
  const request = transport(t, still);
  assert.deepEqual(await generateMotionScene({ ...input, previous: still, params: { motionEdit: 'keep dot', secret: 'not-for-model' } }), still);
  assert.equal(request.mock.callCount(), 1);
  const body = JSON.parse(String(request.mock.calls[0].arguments[1]?.body));
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  const element = body.generationConfig.responseJsonSchema.properties.elements.items;
  assert.ok(element.properties.strokeWidth);
  assert.ok(!element.properties.progress);
  const frame = element.properties.keyframes.items;
  assert.ok(frame.properties.progress);
  assert.ok(!frame.properties.strokeWidth);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'low');
  assert.equal(body.generationConfig.maxOutputTokens, MOTION_OUTPUT_TOKEN_LIMIT);
  const prompt = body.contents[0].parts[0].text;
  assert.match(prompt, /keep dot/);
  assert.match(prompt, /"id":"dot"/);
  assert.doesNotMatch(prompt, /not-for-model/);
});

test('HyperFrames reel prompt includes tempo while standard mode retains existing direction', async t => {
  const request=transport(t,video);
  await generateMotionScene({...input,modelId:'scro:hyperframes',params:{motionMode:'reel',motionBpm:97,motionFps:60}});
  const prompt=JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).contents[0].parts[0].text;
  assert.match(prompt,/Motion Reel direction/);assert.match(prompt,/97 BPM/);assert.match(prompt,/60 fps/);
  await generateMotionScene({...input,modelId:'scro:hyperframes'});
  const standard=JSON.parse(String(request.mock.calls[1].arguments[1]?.body)).contents[0].parts[0].text;
  assert.doesNotMatch(standard,/Motion Reel direction/);
});

test('UI overlay reference is a bounded canvas-aligned data URL', async t => {
  const request = transport(t, video);
  const image = await sharp({ create: { width: 1600, height: 900, channels: 3, background: 'red' } }).png().toBuffer();
  assert.deepEqual(await generateMotionScene({ ...input, modelId: 'scro:ui-animation', images: [image] }), video);
  const content = JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).contents[0].parts;
  assert.match(content[0].text, /click/i);
  assert.equal(content[1].inlineData.mimeType, 'image/jpeg');
  const { width, height } = await sharp(Buffer.from(content[1].inlineData.data, 'base64')).metadata();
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

test('orders separate AI tracks and merges simultaneous keys without losing properties', async t => {
  const keyframes = [{ time: 3, x: 400 }, { time: 0, opacity: 0 }, { time: 3, opacity: 1 }];
  transport(t, { ...video, elements: [{ ...video.elements[0], keyframes }] });
  const scene = await generateMotionScene({ ...input, modelId: 'scro:svg-animation' });
  assert.deepEqual(scene.elements[0].keyframes, [{ time: 0, opacity: 0 }, { time: 3, x: 400, opacity: 1 }]);
});

test('converts text stroke reveals to fades and validates unquoted font names', async t => {
  transport(t, { ...video, elements: [{ id: 'label', type: 'text', text: 'Hello', x: 0, y: 20,
    fontFamily: '"Noto Sans", sans-serif', keyframes: [{ time: 0, progress: 0 }, { time: 2, progress: 1 }] }] });
  const { elements } = await generateMotionScene({ ...input, modelId: 'scro:svg-animation' });
  assert.equal(elements[0].fontFamily, 'Noto Sans, sans-serif');
  assert.deepEqual(elements[0].keyframes, [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }]);
});

test('missing text geometry gets at most one simplified regeneration', async t => {
  const request = transport(t, { ...still, elements: [{ id: 'title', type: 'text', x: 3, y: 10 }] });
  await assert.rejects(generateMotionScene(input), /Missing text geometry/);
  assert.equal(request.mock.callCount(), 2);
  assert.match(String(request.mock.calls[1].arguments[1]?.body), /Use simple complete shapes/);
});

test('unsupported model font names use a safe fallback', async t => {
  transport(t, { ...still, elements: [{ id: 'label', type: 'text', text: 'Hello', x: 0, y: 20, fontFamily: 'bad; font' }] });
  assert.equal((await generateMotionScene(input)).elements[0].fontFamily, 'sans-serif');
});

test('requires motion within the requested video duration', async t => {
  transport(t, video);
  await assert.rejects(generateMotionScene({ ...input, modelId: 'scro:svg-animation', duration: 2 }));
});
