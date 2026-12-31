/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import { TALKING_HEAD_CLIP_MODEL_ID } from '@/service/canvas/core/talking-head-clip';
import type { ModelNodeCardView } from './model-node-card-view';
import { ReactFlowProvider } from '@xyflow/react';
import { CanvasNodeActionsContext } from './port-colors';
import { ModelNodeCardFields } from './model-node-card-fields';

test('Talking Head motion template is a dropdown only, with the transcript below', () => {
  const spec = catalog.find(model => model.id === TALKING_HEAD_CLIP_MODEL_ID)!;
  const prompt = 'Hello from the host';
  const view = {
    id: 'th', spec, catalog, nodes: [], edges: [], characterOptions: [],
    data: { modelId: spec.id, prompt, toolParams: { avatarTemplate: 'walk' } },
    toolParams: { avatarTemplate: 'walk' },
    promptPort: spec.inputs.find(port => port.id === 'prompt'),
    isPromptWired: false, isZh: false, isBusy: false, isFlowRunning: false,
    promptEditorOpen: false, showAdvanced: false, durationSeconds: 15,
    activePreset: '9:16', templateVars: {}, locale: 'en', incomingByHandle: new Map(),
    onUpdateNodeData: () => {}, updateToolParam: () => {},
    setShowAdvanced: () => {}, setPromptEditorOpen: () => {},
  } as unknown as ModelNodeCardView;
  const html = renderToStaticMarkup(<ReactFlowProvider><CanvasNodeActionsContext.Provider value={view as never}><ModelNodeCardFields {...view} /></CanvasNodeActionsContext.Provider></ReactFlowProvider>);
  const templateAt = html.indexOf('Motion template');
  const transcriptAt = html.indexOf(prompt);
  assert.ok(templateAt >= 0, html);
  assert.ok(transcriptAt > templateAt, html);
  assert.match(html, /Walk &amp; Talk/);
  assert.match(html, /aria-label="Transcript"/);
  assert.match(html, />Transcript</);
  assert.doesNotMatch(html, /Append next template/);
  assert.doesNotMatch(html, /Edit below/);
  assert.doesNotMatch(html, /Walk slowly toward the camera/);
  assert.doesNotMatch(html, /Walk &amp; Talk draws a full-body first frame/);
});

test('non-Talking Head fields have no prompt presets even on nodes with legacy selections', () => {
  for (const spec of catalog.filter(model => model.id !== TALKING_HEAD_CLIP_MODEL_ID && model.inputs.some(port => port.id === 'prompt'))) {
    const view = {
      id: 'existing', spec, catalog, nodes: [], edges: [], characterOptions: [],
      data: { modelId: spec.id, prompt: 'Keep my existing prompt', toolParams: { promptTemplate: 'portrait' } },
      toolParams: { promptTemplate: 'portrait' },
      promptPort: spec.inputs.find(port => port.id === 'prompt'),
      isPromptWired: false, isZh: false, isBusy: false, isFlowRunning: false,
      promptEditorOpen: false, showAdvanced: false, durationSeconds: 15,
      activePreset: '9:16', templateVars: {}, locale: 'en', incomingByHandle: new Map(),
      onUpdateNodeData: assert.fail, updateToolParam: assert.fail,
      setShowAdvanced: () => {}, setPromptEditorOpen: () => {},
    } as unknown as ModelNodeCardView;
    const html = renderToStaticMarkup(<ReactFlowProvider><CanvasNodeActionsContext.Provider value={view as never}><ModelNodeCardFields {...view} /></CanvasNodeActionsContext.Provider></ReactFlowProvider>);
    assert.doesNotMatch(html, /Prompt template|Motion template|Append next template|Restore template/, spec.id);
    if (spec.id !== 'ffmpeg:sequence') assert.match(html, /Keep my existing prompt/, spec.id);
  }
});
