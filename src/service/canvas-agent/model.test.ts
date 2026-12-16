import assert from 'node:assert/strict';
import test from 'node:test';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import { CANVAS_AGENT_MODEL_ID, canvasAgentModel } from './model';

test('canvas assistant sends Hydrogen tools through Google AI Studio Interactions', async () => {
  let url = '', key = '';
  let body: Record<string, unknown> = {};
  const model = canvasAgentModel({ apiKey: 'test-key', fetch: async (input, init) => {
    url = String(input);
    key = new Headers(init?.headers).get('x-goog-api-key') ?? '';
    body = JSON.parse(String(init?.body));
    return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'ok' }] }] });
  } });
  const result = await generateText({ model, system: 'Be brief.', prompt: 'hi',
    tools: { get_canvas: tool({ description: 'Read canvas', inputSchema: z.object({}) }) } });
  assert.equal(result.text, 'ok');
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(body.model, 'gemini-4-hydrogen');
  assert.equal(body.system_instruction, 'Be brief.');
  assert.match(JSON.stringify(body.tools), /get_canvas/);
  assert.equal(key, 'test-key');
  assert.equal(model.modelId, CANVAS_AGENT_MODEL_ID);
});

test('canvas assistant requires GOOGLE_GENERATIVE_AI_API_KEY', () => {
  assert.throws(() => canvasAgentModel({ apiKey: '' }), /GOOGLE_GENERATIVE_AI_API_KEY/);
});
