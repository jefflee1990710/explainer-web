import assert from 'node:assert/strict';
import test from 'node:test';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import { canvasAgentModel } from './model';

test('assistant sends system instructions and tools to Gemini 3.8 Flash', async () => {
  const model = canvasAgentModel({ apiKey: 'test-key', fetch: async (input, init) => {
    assert.equal(String(input), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'test-key');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.systemInstruction.parts[0].text, 'Be brief.');
    assert.equal(body.tools[0].functionDeclarations[0].name, 'get_canvas');
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] });
  } });
  assert.equal(model.modelId, 'gemini-3.8-flash');
  const result = await generateText({ model, system: 'Be brief.', prompt: 'hi', maxRetries: 0,
    tools: { get_canvas: tool({ description: 'Read canvas', inputSchema: z.object({}) }) },
  });
  assert.equal(result.text, 'ok');
});

test('assistant accepts the alternate Google key but never uses ArgoLink alone', () => {
  const env = process.env;
  try {
    process.env = { NODE_ENV: env.NODE_ENV, ARGOLINK_API_KEY: 'unused', GOOGLE_API_KEY: 'alternate' };
    assert.equal(canvasAgentModel().modelId, 'gemini-3.8-flash');
    delete process.env.GOOGLE_API_KEY;
    assert.throws(() => canvasAgentModel(), /GOOGLE_GENERATIVE_AI_API_KEY/);
  } finally { process.env = env; }
});
