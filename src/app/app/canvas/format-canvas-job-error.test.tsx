// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { serializeCanvasNodes } from '@/presentation/serialize/canvas';
import { describeFlowFailures } from './flow-header-status';
import { formatCanvasJobError } from './format-canvas-job-error';
import { ModelNodeFailedBanner } from './nodes/model-node-failed-banner';
import { QuickRunOutput } from './quick-run-output';

Object.assign(globalThis, { React });

test('legacy and serialized errors use the viewer locale on flows, toasts and cards', () => {
  const node = { id: 'm', type: 'model' as const, position: { x: 0, y: 0 },
    data: { status: 'failed' as const, lastError: '缺少必要輸入：prompt, image；上游節點尚未產生輸出' } };
  const saved = serializeCanvasNodes([node]);
  assert.deepEqual(serializeCanvasNodes(saved), saved);
  for (const item of [node, ...saved]) {
    for (const isZh of [false, true]) {
      const messages = [
        formatCanvasJobError(undefined, item.data.lastError, isZh),
        describeFlowFailures([item], ['m'], [], isZh ? 'zh-Hant' : 'en')[0].error!,
        renderToStaticMarkup(<ModelNodeFailedBanner data={item.data} isZh={isZh} />),
        renderToStaticMarkup(<QuickRunOutput node={item} title="Demo" stale={false} isZh={isZh} />),
      ];
      for (const message of messages) {
        assert.match(message, isZh ? /缺少必要輸入：提示詞、輸入圖片/ : /Missing required inputs: Prompt, Image/);
        if (!isZh) assert.doesNotMatch(message, /\p{Script=Han}/u);
      }
    }
  }
});

test('only known field names survive a validation diagnostic', () => {
  const message = formatCanvasJobError(undefined, 'Missing required inputs: refImages, SECRET, https://private', false);
  assert.match(message, /Ref Images/);
  assert.doesNotMatch(message, /SECRET|private/);
});
