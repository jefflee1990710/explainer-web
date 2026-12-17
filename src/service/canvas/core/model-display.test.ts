import assert from 'node:assert/strict';
import test from 'node:test';
import { displayModelText } from './model-display';

test('saved prompts display model IDs without the routing prefix', () => {
  assert.equal(displayModelText('Kling 4.5 Preview (argolink:kling-4.5-preview), ArgoLink:gpt-6.3-astra'),
    'Kling 4.5 Preview (kling-4.5-preview), gpt-6.3-astra');
  assert.equal(displayModelText('google:gemini {{shot}} 9:16'), 'google:gemini {{shot}} 9:16');
});
