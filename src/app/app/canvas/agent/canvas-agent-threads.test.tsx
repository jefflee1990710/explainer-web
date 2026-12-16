// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasAgentThreads, highlightThreadMatch } from './canvas-agent-threads';
import { CanvasAgentPins, mergePinnedMessages } from './canvas-agent-pins';
Object.assign(globalThis, { React });

const props = { canvasId: 'canvas', threadId: 'default', isZh: true, disabled: true };
const older = { role: 'user' as const, text: 'older', id: '1', language: 'en', createdAt: '2026-01-01', pinnedAt: '2026-01-02' };
const recent = { ...older, id: '2', text: 'new', pinnedAt: undefined };

test('thread switcher exposes translated history and new chat controls and marks literal matches', () => {
  const html = renderToStaticMarkup(<CanvasAgentThreads {...props} onSwitch={() => {}} onLoading={() => {}} />);
  assert.match(html, /對話記錄/);
  assert.match(html, /新增對話/);
  assert.match(html, /搜尋標題和訊息/);
  assert.match(html, /disabled=""/);
  const match = renderToStaticMarkup(<>{highlightThreadMatch('hello <script>A.*</script>', 'a.*')}</>);
  assert.match(match, /<mark[^>]*>A\.\*<\/mark>/);
  assert.doesNotMatch(match, /<script>/);
});

test('pinned content survives pagination, uses current content, and vanishes on clear', () => {
  assert.deepEqual(mergePinnedMessages([older], [recent]), [older]);
  const updated = { ...older, text: 'updated' };
  assert.deepEqual(mergePinnedMessages([older], [updated, recent]), [updated]);
  assert.deepEqual(mergePinnedMessages([older], []), []);
  const html = renderToStaticMarkup(<CanvasAgentPins {...props} messages={[older, recent]}>{pin => <>{pin(older)}{pin(recent)}</>}</CanvasAgentPins>);
  assert.match(html, /置頂訊息/);
  assert.match(html, /older/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /aria-pressed="false"/);
});
