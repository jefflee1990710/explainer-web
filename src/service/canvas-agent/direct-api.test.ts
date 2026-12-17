import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from 'ai';
import { z } from 'zod';
import { directGenerate } from './direct-api';

const input = { system: 'test', messages: [{ role: 'user' as const, content: 'hi' }], maxSteps: 3 };
const candidate = (...parts: object[]) => ({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] });
const call = (name: string, args = {}) => ({ functionCall: { name, args }, thoughtSignature: 'c2ln' });
const event = (value: object) => new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`);
const headers = { 'content-type': 'text/event-stream' };
const original = globalThis.fetch, env = process.env;
test.beforeEach(() => {
  process.env = { ...env, ARGOLINK_API_KEY: 'unused', GOOGLE_GENERATIVE_AI_API_KEY: 'test' };
});
test.afterEach(() => {
  globalThis.fetch = original;
  process.env = env;
});

test('Gemini 3.8 Flash streams before completion', async () => {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.8-flash:streamGenerateContent/);
    assert.equal(JSON.parse(String(init?.body)).generationConfig.maxOutputTokens, 16384);
    return new Response(new ReadableStream({ start(controller) {
      out = controller;
      out.enqueue(event(candidate({ text: 'Done' })));
    } }), { headers });
  };
  const result = await directGenerate({ ...input, onText(text) {
    if (!text) return;
    assert.equal(text, 'Done');
    out.close();
  } });
  assert.equal(result.text, 'Done');
});

test('first output deadline includes connection time and manual Stop cancels without retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let requests = 0;
  for (const manual of [false, true]) {
    const stop = new AbortController();
    globalThis.fetch = async (_, init) => {
      requests++;
      if (manual) stop.abort(new Error('manual stop'));
      else {
        t.mock.timers.tick(119_999);
        assert.equal(init?.signal?.aborted, false);
        t.mock.timers.tick(1);
      }
      init?.signal?.throwIfAborted();
      throw new Error('expected abort');
    };
    await assert.rejects(directGenerate({ ...input, signal: stop.signal, onText() {} }), manual ? /manual stop/ : /first output timeout/);
  }
  assert.equal(requests, 2);
});

test('each text delta renews the 90s idle budget after first output', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let signal!: AbortSignal;
  const delta = event(candidate({ text: 'a' }));
  globalThis.fetch = async (_, init) => {
    signal = init!.signal!;
    return new Response(new ReadableStream({ start(controller) {
      out = controller;
      out.enqueue(delta);
    } }), { headers });
  };
  const seen: string[] = [];
  await assert.rejects(directGenerate({ ...input, onText(text) {
    if (!text) return;
    seen.push(text);
    t.mock.timers.tick(89_999);
    assert.equal(signal.aborted, false);
    if (text === 'a') out.enqueue(delta);
    else {
      t.mock.timers.tick(1);
      assert.equal(signal.aborted, true);
      out.error(signal.reason);
    }
  } }), /timeout|timed out|abort/i);
  assert.deepEqual(seen, ['a', 'aa']);
});

test('streamed approval stops later tools and a failed stream executes none', async () => {
  let later = 0, approvals = 0, requests = 0;
  const options = { ...input, onText() {}, tools: {
    request_execution: tool({ inputSchema: z.object({}), execute: async () => { approvals++; return {}; } }),
    later: tool({ inputSchema: z.object({}), execute: async () => { later++; return {}; } }),
  } };
  globalThis.fetch = async () => new Response(new ReadableStream({ start(controller) {
    const chunk = candidate(call('request_execution'), call('later'));
    if (++requests === 1) Reflect.deleteProperty(chunk.candidates[0], 'finishReason');
    controller.enqueue(event(chunk));
    if (requests === 1) controller.enqueue(event({ error: { code: 503, message: 'failed', status: 'UNAVAILABLE' } }));
    controller.close();
  } }), { headers });
  await assert.rejects(directGenerate(options));
  assert.equal(approvals, 0);
  assert.equal((await directGenerate(options)).endedOnToolCalls, true);
  assert.equal(requests, 2);
  assert.equal(approvals, 1);
  assert.equal(later, 0);
});

test('a failed Gemini continuation never switches provider or replays an edit', async () => {
  const urls: string[] = [];
  let edits = 0;
  globalThis.fetch = async url => {
    urls.push(String(url));
    if (urls.length === 1) return Response.json(candidate(call('edit')));
    return new Response('busy', { status: 503 });
  };
  await assert.rejects(directGenerate({ ...input, tools: {
    edit: tool({ inputSchema: z.object({}), execute: async () => { edits++; return {}; } }),
  } }));
  assert.equal(edits, 1);
  assert.deepEqual(urls, Array(2).fill('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'));
});

test('Gemini validates arguments and continues with signed function results', async () => {
  let requests = 0, executed = 0;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    if (requests) {
      assert.equal(body.contents.at(-2).parts[0].thoughtSignature, 'c2ln');
      const result = body.contents.at(-1).parts[0].functionResponse;
      assert.equal(result.name, 'check');
      if (requests === 1) assert.match(JSON.stringify(result.response), /invalid input/i);
    }
    requests++;
    return Response.json(candidate(requests === 3 ? { text: 'Done' } : call('check', { value: requests === 1 ? 'bad' : 2 })));
  };
  const result = await directGenerate({ ...input, tools: {
    check: tool({ inputSchema: z.object({ value: z.number() }), execute: async args => { executed++; return args; } }),
  } });
  assert.equal(executed, 1);
  assert.equal(requests, 3);
  assert.deepEqual(result, { text: 'Done', endedOnToolCalls: false });
});
