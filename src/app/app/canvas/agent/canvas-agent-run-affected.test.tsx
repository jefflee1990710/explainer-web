// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- local Node test only
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- local Node test only
import { it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CanvasNode } from '@/model/canvas';
import type { CanvasAgentMessageDto } from '@/model/canvas-agent';
import { CanvasAgentRunAffected } from './canvas-agent-run-affected';

Object.assign(globalThis, { React });
const nodes: CanvasNode[] = [
  { id: 'new', type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'test', status: 'idle' } },
  { id: 'old', type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'test', status: 'completed', outputUrl: 'old.png', staleOutputUrl: 'old.png' } },
  { id: 'good', type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'test', status: 'completed', outputUrl: 'good.png' } },
];
const message: CanvasAgentMessageDto = {
  id: 'reply', role: 'assistant', text: 'Updated', language: 'en', createdAt: '',
  ops: [{ kind: 'add_node', node: nodes[0] }, { kind: 'mark_stale', nodeIds: ['old'] }],
};
const render = (current = message, disabled = false, currentNodes = nodes) => renderToStaticMarkup(
  <CanvasAgentRunAffected message={current} nodes={currentNodes} edges={[]} isZh={false} disabled={disabled} onRun={async () => {}} />,
);

it('offers new and outdated work after applied edits, preserving completed branches', () => {
  const html = render();
  assert.match(html, /Run new &amp; outdated nodes \(2\)/);
  assert.doesNotMatch(html, /disabled=""/);
  assert.match(render(message, true), /disabled=""/);
  assert.match(render(message, false, [nodes[2]]), /disabled=""/);
});

it('does not offer execution for unapplied, undone, user, or layout-only messages', () => {
  assert.equal(render({ ...message, proposal: { groups: [], executionRequested: false } }), '');
  assert.equal(render({ ...message, undone: true }), '');
  assert.equal(render({ ...message, role: 'user' }), '');
  assert.equal(render({ ...message, ops: [{ kind: 'move_node', nodeId: 'new', position: { x: 1, y: 1 } }] }), '');
});
