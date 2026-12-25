// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasAgentExecutionConfirmation } from './canvas-agent-execution-confirmation';
import { CanvasAgentMessage } from './canvas-agent-message';
import { canvasAgentCopy } from './canvas-agent-copy';
Object.assign(globalThis, { React });

test('execution scope shows only nodes needing updates without pricing or executing', () => {
  const html = renderToStaticMarkup(<CanvasAgentExecutionConfirmation isZh={false} disabled={false} messageId="msg" onConfirm={async()=>assert.fail()} quote={{
    id:'q', fingerprint:'f', expiresAt:'', blockers:[], request:{nodeIds:['a','b','c'], mode:'run'}, unknownPrice:true, totalUsd:0.1234,
    nodes:[{id:'a',label:'Clip',willRun:true,costUsd:0.1234},{id:'b',label:'Writer',willRun:true,costUsd:null,tokenRates:{inputUsdPerMillion:1.5,outputUsdPerMillion:6}},{id:'c',label:'Still',willRun:false,costUsd:0}],
  }} />);
  for (const pattern of [/Confirm execution scope/, /Clip/, /Writer/, /Run/, /paid nodes uses credits/, /Confirm and run/]) assert.match(html, pattern);
  assert.doesNotMatch(html, /Still|Reuse output|subtotal|total|\$|USD|million|unknown|charge|pays/i);
});

test('message previews scene timing and scoped edits without exposing patch values', () => {
  const html = renderToStaticMarkup(<CanvasAgentMessage role="assistant" isZh={false} copy={canvasAgentCopy(false)} planPreview={{goal:'video',scenes:[{visualDescription:'Morning skyline',durationSec:4}]}} ops={[
    {kind:'update_node',nodeId:'writer',patch:{prompt:'hidden input'}}, {kind:'mark_stale',nodeIds:['clip']}, {kind:'remove_edge',edgeId:'old-edge'},
  ]} />);
  for (const pattern of [/Morning skyline/,/4s/,/writer/,/prompt/,/clip/,/old-edge/]) assert.match(html,pattern);
  assert.doesNotMatch(html,/hidden input/);
});
