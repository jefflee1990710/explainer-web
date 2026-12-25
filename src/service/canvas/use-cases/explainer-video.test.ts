import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { explainerVideoSchema } from '../core/explainer-video';
import { generateExplainerPlan } from './explainer-video';

const config = explainerVideoSchema.parse({ topic: 'Clouds', language: 'zh-TW', style: 'whiteboard', duration: 15, aspectRatio: '16:9', captions: 'bold' });
const plan = { stage: 'One drop', background: '#FFFFFF', accent: '#125988',
  scenes: ['水從哪裡來？', '水蒸氣遇冷凝結。', '抬頭看看雲。'].map(narration => ({ narration, visual: 'Draw a droplet.' })) };

// Keep real request serialization and provider response decoding, but never contact ArgoLink.
function mockChat(t: TestContext, content: unknown, tokens = 650) {
  const previous = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = 'test';
  t.after(() => { if (previous === undefined) delete process.env.ARGOLINK_API_KEY; else process.env.ARGOLINK_API_KEY = previous; });
  return t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://argolink.io/v1/chat/completions');
    assert.ok(init.signal);
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, 'gpt-6.3-astra');
    assert.equal(body.max_completion_tokens, 4096);
    assert.match(body.messages[0].content, /zh-TW/);
    assert.match(body.messages[0].content, /Black ink/);
    return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 500, completion_tokens: tokens } });
  });
}

test('single bounded Astra planning request returns validated prose', async t => {
  const request = mockChat(t, plan);
  assert.deepEqual(await generateExplainerPlan(config), plan);
  assert.equal(request.mock.callCount(), 1);
});

for (const [name, value] of Object.entries({ extra: { ...plan, code: 'run()' }, markup: { ...plan, stage: '<script>' },
  count: { ...plan, scenes: [] }, pacing: { ...plan, scenes: plan.scenes.map(scene => ({ ...scene, narration: '水'.repeat(80) })) }, usage: plan })) {
  test(`rejects ${name} without retry`, async t => {
    const request = mockChat(t, value, name === 'usage' ? 4097 : 500);
    await assert.rejects(generateExplainerPlan(config));
    assert.equal(request.mock.callCount(), 1);
  });
}
