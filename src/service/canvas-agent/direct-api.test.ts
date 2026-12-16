import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from 'ai';
import { z } from 'zod';
import { directGenerate } from './direct-api';

function sse(events: object[]) {
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

test('Hydrogen streams reply text before the model response finishes', async () => {
  const original = globalThis.fetch, key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test';
  let release!: () => void;
  let first!: () => void;
  const preview = new Promise<void>(resolve => { first = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  globalThis.fetch = async (_, init) => {
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({ async start(controller) {
      const emit = (event: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      emit({ event_type: 'step.start', index: 0, step: { type: 'model_output', content: [] } });
      emit({ event_type: 'step.delta', index: 0, delta: { type: 'text', text: 'Live' } });
      await gate;
      emit({ event_type: 'step.delta', index: 0, delta: { type: 'text', text: ' reply' } });
      emit({ event_type: 'step.stop', index: 0 });
      emit({ event_type: 'interaction.completed', interaction: { status: 'completed' } });
      controller.close();
    } }), { headers: { 'content-type': 'text/event-stream' } });
  };
  const texts: string[] = [];
  try {
    const turn = directGenerate({ system: 'test', messages: [{ role: 'user', content: 'hi' }], maxSteps: 1,
      onText: text => { texts.push(text); if (text === 'Live') first(); } });
    await preview;
    assert.deepEqual(texts, ['', 'Live']);
    release();
    assert.deepEqual(await turn, { text: 'Live reply', endedOnToolCalls: false });
    assert.equal(texts.at(-1), 'Live reply');
  } finally {
    release(); globalThis.fetch = original;
    if (key === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = key;
  }
});

test('provider stream failure rejects the turn without executing tools', async () => {
  const original = globalThis.fetch, key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test';
  globalThis.fetch = async () => new Response('Unavailable', { status: 503 });
  let executed = 0;
  try {
    await assert.rejects(directGenerate({ system: 'test', messages: [{ role: 'user', content: 'hi' }], maxSteps: 1,
      onText: () => {}, tools: { check: tool({ inputSchema: z.object({}), execute: async () => { executed++; return {}; } }) } }));
    assert.equal(executed, 0);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = key;
  }
});

test('streamed execution approval stops before later tool side effects', async () => {
  const original = globalThis.fetch, key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test';
  globalThis.fetch = async () => sse([
    { event_type: 'step.start', index: 0, step: { type: 'function_call', id: 'a', name: 'request_execution', arguments: {} } },
    { event_type: 'step.stop', index: 0 },
    { event_type: 'step.start', index: 1, step: { type: 'function_call', id: 'b', name: 'later', arguments: {} } },
    { event_type: 'step.stop', index: 1 },
    { event_type: 'interaction.completed', interaction: { status: 'requires_action' } },
  ]);
  let executed = 0, later = 0;
  const progress: string[] = [];
  try {
    const result = await directGenerate({ system: 'test', messages: [{ role: 'user', content: 'run' }], maxSteps: 3,
      onText: () => {}, onProgress: name => progress.push(name), tools: {
        request_execution: tool({ inputSchema: z.object({}), execute: async () => { executed++; return {}; } }),
        later: tool({ inputSchema: z.object({}), execute: async () => { later++; return {}; } }),
      } });
    assert.deepEqual(progress, ['request_execution']);
    assert.equal(executed, 1); assert.equal(later, 0); assert.equal(result.endedOnToolCalls, true);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = key;
  }
});

test('Hydrogen tool loop validates arguments, returns results, and stops for execution approval', async () => {
  const original = globalThis.fetch, key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test';
  let requests = 0, executed = 0;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'gemini-4-hydrogen');
    requests++;
    if (requests === 1) return Response.json({ status: 'requires_action', steps: [
      { type: 'function_call', name: 'check', id: 'a', arguments: { value: 'invalid' }, signature: 'signed-call' },
    ] });
    if (requests === 2) {
      assert.match(JSON.stringify(body.input), /error/);
      assert.match(JSON.stringify(body.input), /signed-call/);
      return Response.json({ status: 'requires_action', steps: [
        { type: 'function_call', name: 'check', id: 'b', arguments: { value: 2 } },
      ] });
    }
    assert.match(JSON.stringify(body.input), /function_result/);
    return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Done' }] }] });
  };
  try {
    const result = await directGenerate({ system: 'test', messages: [{ role: 'user', content: 'test' }], maxSteps: 3,
      tools: { check: tool({ inputSchema: z.object({ value: z.number() }), execute: async args => { executed++; return args; } }) } });
    assert.equal(executed, 1);
    assert.equal(requests, 3);
    assert.deepEqual(result, { text: 'Done', endedOnToolCalls: false });
    let later = 0;
    globalThis.fetch = async () => Response.json({ status: 'requires_action', steps: [
      { type: 'function_call', name: 'request_execution', id: 'c', arguments: {} },
      { type: 'function_call', name: 'later', id: 'd', arguments: {} },
    ] });
    const stopped = await directGenerate({ system: 'test', messages: [{ role: 'user', content: 'run' }], maxSteps: 3, tools: {
      request_execution: tool({ inputSchema: z.object({}), execute: async () => ({ pending: true }) }),
      later: tool({ inputSchema: z.object({}), execute: async () => { later++; return {}; } }),
    } });
    assert.equal(stopped.endedOnToolCalls, true);
    assert.equal(later, 0);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = key;
  }
});
