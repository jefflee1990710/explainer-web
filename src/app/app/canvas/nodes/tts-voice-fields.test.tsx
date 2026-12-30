/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import { TALKING_HEAD_CLIP_MODEL_ID } from '@/service/canvas/core/talking-head-clip';
import type { ModelNodeCardView } from './model-node-card-view';
import { ModelNodeCardFields } from './model-node-card-fields';

function html(toolParams: Record<string, unknown>) {
  const spec = catalog.find(model => model.id === TALKING_HEAD_CLIP_MODEL_ID)!;
  const view = {
    id: 'th', spec, catalog, nodes: [], edges: [],
    characterOptions: [{ id: 'char-1', name: 'Iris Florist' }],
    data: { modelId: spec.id, prompt: 'Hello', toolParams },
    toolParams, promptPort: spec.inputs.find(port => port.id === 'prompt'),
    isPromptWired: false, isZh: false, isBusy: false, isFlowRunning: false,
    promptEditorOpen: false, showAdvanced: false, durationSeconds: 15,
    activePreset: '9:16', templateVars: {}, locale: 'en',
    onUpdateNodeData: () => {}, updateToolParam: () => {},
    setShowAdvanced: () => {}, setPromptEditorOpen: () => {},
  } as unknown as ModelNodeCardView;
  return renderToStaticMarkup(<ModelNodeCardFields {...view} />);
}

test('Talking Head voice starts with a source toggle, then only the default preset', () => {
  const markup = html({});
  assert.match(markup, /Voice source/);
  assert.match(markup, />Default</);
  assert.match(markup, />Character</);
  assert.match(markup, />Clone</);
  assert.match(markup, /Voice preset/);
  assert.doesNotMatch(markup, /Upload voice to clone/);
  assert.doesNotMatch(markup, /\(None \/ Use wired image\)/);
});

test('Clone mode shows upload or a readable clone name, never the raw voice id', () => {
  const empty = html({ voiceSource: 'clone' });
  assert.match(empty, /Upload voice to clone/);
  assert.doesNotMatch(empty, /Voice preset/);
  const named = html({ voiceSource: 'clone', ttsVoiceId: '6b33c3f6a3d43cdeadbeef', ttsVoiceName: 'My Cantonese voice' });
  assert.match(named, /My Cantonese voice/);
  assert.doesNotMatch(named, /6b33c3f6a3d43c/);
  const unnamed = html({ voiceSource: 'clone', ttsVoiceId: '6b33c3f6a3d43cdeadbeef', ttsVoiceName: '6b33c3f6a3d43c69252068c5.mp3' });
  assert.match(unnamed, /Custom voice/);
  assert.doesNotMatch(unnamed, /6b33c3f6a3d43c/);
});

test('Character mode shows the character picker inside Voice', () => {
  const markup = html({ voiceSource: 'character', characterId: 'char-1' });
  assert.match(markup, /Voice source/);
  assert.match(markup, /Iris Florist/);
  assert.doesNotMatch(markup, /Upload voice to clone/);
  assert.doesNotMatch(markup, /Voice preset/);
  assert.doesNotMatch(markup, /\(None \/ Use wired image\)/);
});
