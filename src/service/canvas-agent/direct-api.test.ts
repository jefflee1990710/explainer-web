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
const googleKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY, alternateKey = process.env.GOOGLE_API_KEY;
test.beforeEach(() => {
  process.env.ARGOLINK_API_KEY = 'test';
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
});
test.afterEach(() => {
  globalThis.fetch = original;
  if (googleKey !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = googleKey;
  if (alternateKey !== undefined) process.env.GOOGLE_API_KEY = alternateKey;
  if (key === undefined) delete process.env.ARGOLINK_API_KEY;
  else process.env.ARGOLINK_API_KEY = key;
});

test('Astra streams before completion', async () => {
  let requests = 0;
  let out!: ReadableStreamDefaultController<Uint8Array>;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, response.model);
    assert.equal(body.max_output_tokens, 16384);
    assert.equal(body.stream, true);
    requests++;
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
  assert.equal(requests, 1);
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
  assert.equal(requests, 3); // Two timeouts, then one manual stop.
});

test('each text delta renews the 90s idle budget after first output', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let signal!: AbortSignal;
  const delta = event({ type: 'response.output_text.delta', item_id: message.id, delta: 'a' });
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/messages')) throw new Error('fallback timeout');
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
  globalThis.fetch = async url => String(url).endsWith('/messages') ? new Response('busy', { status: 503 }) : new Response(new ReadableStream({ start(controller) {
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

test('failed continuation switches to Fable then Carbon without replaying edits', async t => {
  const original = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'mock';
  t.after(() => {
    if (original === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = original;
  });
  const urls: string[] = [], bodies: string[] = [];
  let edits = 0;
  globalThis.fetch = async (url, init) => {
    urls.push(String(url));
    bodies.push(String(init?.body));
    if (urls.length === 1) return Response.json({ ...response, output: [call('edit')] });
    if (urls.length <= 3) return new Response('Unavailable', { status: 502 });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Recovered' }] }, finishReason: 'STOP' }] });
  };
  const result = await directGenerate({ ...input, tools: {
    edit: tool({ inputSchema: z.object({}), execute: async () => ({ receipt: `saved-${++edits}` }) }),
  } });
  assert.equal(edits, 1);
  assert.equal(result.text, 'Recovered');
  assert.equal(urls.length, 4);
  assert.match(urls[2], /argolink.io\/v1\/messages/);
  assert.match(bodies[2], /claude-fable-5-2/);
  assert.match(urls[3], /generativelanguage.googleapis.com.*gemini-4-carbon/);
  for (const body of bodies.slice(1)) assert.match(body, /saved-1/);
});

test('malformed Astra streaming events fall back without executing provisional tools', async () => {
  let requests = 0, edits = 0;
  globalThis.fetch = async url => {
    requests++;
    if (String(url).endsWith('/responses')) return new Response(new ReadableStream({ start(controller) {
      const item = call('edit');
      controller.enqueue(event({ type: 'response.output_item.added', output_index: 0, item }));
      controller.enqueue(event({ type: 'response.output_item.done', output_index: 0, item }));
      controller.enqueue(event({ type: 'response.output_text.delta', delta: ' ', sequence_number: 0, output_index: 0 }));
      controller.close();
    } }), { headers });
    assert.match(String(url), /\/messages$/);
    return new Response([
      'event: message_start\ndata: ' + JSON.stringify({ type: 'message_start', message: { id: 'msg_fallback', type: 'message', role: 'assistant', model: 'claude-fable-5-2', content: [], usage: { input_tokens: 1, output_tokens: 0 } } }),
      'event: content_block_start\ndata: ' + JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
      'event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Recovered' } }),
      'event: content_block_stop\ndata: ' + JSON.stringify({ type: 'content_block_stop', index: 0 }),
      'event: message_delta\ndata: ' + JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }),
      'event: message_stop\ndata: ' + JSON.stringify({ type: 'message_stop' }),
    ].join('\n\n') + '\n\n', { headers });
  };
  const result = await directGenerate({ ...input, onText() {}, tools: {
    edit: tool({ inputSchema: z.object({}), execute: async () => { edits++; return {}; } }),
  } });
  assert.equal(result.text, 'Recovered');
  assert.equal(edits, 0);
  assert.equal(requests, 2);
});

for (const message of [
  "missing_required_parameter · invalid_request_error · Missing required parameter: 'input[4].id'.",
  'No available accounts: no available accounts',
  'Unable to download content from the provided URL before the timeout.',
]) {
  test(`Astra provider compatibility failure recovers without replaying an edit: ${message}`, async () => {
    let requests = 0, edits = 0;
    globalThis.fetch = async (url, init) => {
      requests++;
      if (requests === 1) return Response.json({ ...response, output: [call('edit')] });
      if (requests === 2) return Response.json({ error: { message, type: 'invalid_request_error' } }, { status: 400 });
      assert.match(String(url), /\/messages$/);
      assert.match(String(init?.body), /saved-once/);
      return Response.json({ id: 'msg_fallback', type: 'message', role: 'assistant', model: 'claude-fable-5-2', content: [{ type: 'text', text: 'Recovered' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
    };
    const result = await directGenerate({ ...input, tools: {
      edit: tool({ inputSchema: z.object({}), execute: async () => { edits++; return { receipt: 'saved-once' }; } }),
    } });
    assert.equal(result.text, 'Recovered');
    assert.equal(edits, 1);
    assert.equal(requests, 3);
  });
}

test('ordinary validation and authentication failures do not switch providers', async () => {
  for (const status of [400, 401, 403]) {
    let requests = 0;
    globalThis.fetch = async () => {
      requests++;
      return Response.json({ error: { message: 'Invalid input or credentials', type: 'invalid_request_error' } }, { status });
    };
    await assert.rejects(directGenerate(input), /Invalid input or credentials/);
    assert.equal(requests, 1);
  }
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
