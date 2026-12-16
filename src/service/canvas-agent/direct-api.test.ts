import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from 'ai';
import { z } from 'zod';
import { directGenerate } from './direct-api';

const input = { system: 'test', messages: [{ role: 'user' as const, content: 'hi' }], maxSteps: 3 };
const response = { id: 'resp_test', created_at: 1, model: 'gpt-6.3-astra', usage: { input_tokens: 1, output_tokens: 2 } };
const complete = { type: 'response.completed', response };
const message = { id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Done', annotations: [] }] };
const call = (name: string, args = {}) => ({ type: 'function_call', status: 'completed', id: `fc_${name}`, call_id: `call_${name}`, name, arguments: JSON.stringify(args) });
const event = (value: object) => new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`);
const headers = { 'content-type': 'text/event-stream' };
const original = globalThis.fetch, key = process.env.ARGOLINK_API_KEY;
test.beforeEach(() => { process.env.ARGOLINK_API_KEY = 'test'; });
test.afterEach(() => {
  globalThis.fetch = original;
  if (key === undefined) delete process.env.ARGOLINK_API_KEY;
  else process.env.ARGOLINK_API_KEY = key;
});

test('Astra retries two transient HTTP errors and streams before completion', async () => {
  let requests = 0;
  let out!: ReadableStreamDefaultController<Uint8Array>;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, response.model);
    assert.equal(body.max_output_tokens, 16384);
    assert.equal(body.stream, true);
    if (++requests < 3) return Response.json({ error: { message: 'busy', type: 'server_error' } }, { status: 503, headers: { 'retry-after': '0.01' } });
    return new Response(new ReadableStream({ start(controller) {
      out = controller;
      out.enqueue(event({ type: 'response.output_item.added', output_index: 0, item: message }));
      out.enqueue(event({ type: 'response.output_text.delta', item_id: message.id, delta: 'Done' }));
    } }), { headers });
  };
  const result = await directGenerate({ ...input, onText(text) {
    if (!text) return;
    assert.equal(text, 'Done');
    out.enqueue(event({ type: 'response.output_item.done', output_index: 0, item: message }));
    out.enqueue(event(complete));
    out.close();
  } });
  assert.equal(requests, 3);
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
  const delta = event({ type: 'response.output_text.delta', item_id: message.id, delta: 'a' });
  globalThis.fetch = async (_, init) => {
    signal = init!.signal!;
    return new Response(new ReadableStream({ start(controller) {
      out = controller;
      out.enqueue(event({ type: 'response.output_item.added', output_index: 0, item: message }));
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
    [call('request_execution'), call('later')].forEach((item, output_index) => {
      controller.enqueue(event({ type: 'response.output_item.added', output_index, item }));
      controller.enqueue(event({ type: 'response.output_item.done', output_index, item }));
    });
    controller.enqueue(event(++requests === 1 ? { type: 'response.failed', response: { ...response, error: { code: 'server_error', message: 'failed' } } } : complete));
    controller.close();
  } }), { headers });
  await assert.rejects(directGenerate(options));
  assert.equal(approvals, 0);
  assert.equal((await directGenerate(options)).endedOnToolCalls, true);
  assert.equal(requests, 2);
  assert.equal(approvals, 1);
  assert.equal(later, 0);
});

test('Astra validates arguments and continues with linked function results', async () => {
  let requests = 0, executed = 0;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    if (requests) {
      assert.equal(body.input.at(-1).type, 'function_call_output');
      assert.equal(body.input.at(-1).call_id, 'call_check');
      if (requests === 1) assert.match(body.input.at(-1).output, /error/);
    }
    requests++;
    return Response.json({ ...response, output: [requests === 3 ? message : call('check', { value: requests === 1 ? 'bad' : 2 })] });
  };
  const result = await directGenerate({ ...input, tools: {
    check: tool({ inputSchema: z.object({ value: z.number() }), execute: async args => { executed++; return args; } }),
  } });
  assert.equal(executed, 1);
  assert.equal(requests, 3);
  assert.deepEqual(result, { text: 'Done', endedOnToolCalls: false });
});
