import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from 'ai';
import { z } from 'zod';
import { directGenerate } from './direct-api';

test('Carbon tool loop validates arguments, returns results, and stops for execution approval', async () => {
  const original = globalThis.fetch, key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test';
  let requests = 0, executed = 0;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'gemini-4-carbon');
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
