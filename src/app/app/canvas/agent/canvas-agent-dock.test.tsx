// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import type { SendCanvasAgentMessageInput } from '@/presentation/actions/canvas-agent';
import { canvasAgentCopy } from './canvas-agent-copy';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CanvasNodeData } from '@/model/canvas';

test('only continuity is available and requires a current video', async () => {
  Object.assign(globalThis, { React });
  const { CanvasVideoReviewActions } = await import('./canvas-video-review-actions');
  const { STATIC_CANVAS_MODELS } = await import('@/service/canvas/catalog/model-catalog');
  const modelId = STATIC_CANVAS_MODELS.find(spec => spec.category === 'video' && spec.output.type === 'video')!.id;
  const render = (data: CanvasNodeData) => renderToStaticMarkup(<CanvasVideoReviewActions
    node={{ id: 'clip', type: 'model', position: { x: 0, y: 0 }, data }} isZh disabled={false} onAsk={() => assert.fail()} />);
  assert.equal(render({ modelId }), '');
  const current = render({ modelId, outputUrl: 'clip.mp4', status: 'completed' });
  assert.doesNotMatch(current, /AI 影片提示詞審查/);
  assert.match(current, /風格連貫性分析/);
  assert.doesNotMatch(render({ modelId, outputUrl: 'old', staleOutputUrl: 'old' }), /風格連貫性分析/);
  assert.doesNotMatch(render({ modelId, outputUrl: 'old', status: 'running' }), /風格連貫性分析/);
  assert.equal(render({ outputKind: 'image', outputUrl: 'still' }), '');
});

test('dock scopes drafts, uses Agent on retry and recovers from a stopped stream', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost', pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.HTMLDialogElement.prototype.close = () => {};
  // jsdom has no layout. Simulate an overflowing message list on initial load.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollHeight', { get: () => 1200 });
  const calls: SendCanvasAgentMessageInput[] = [];
  let stoppedId = '';
  let finish = () => {};
  // Stub server boundaries before importing the dock, including the unrelated chatroom poll.
  const mocks = {
    'canvas-conversation': { canvasChatUnreadAction: async () => ({ count: 0 }) },
    'canvas-agent-threads': {
      listPinnedCanvasAgentMessagesAction: async () => [],
      createCanvasAgentThreadAction: async () => ({ id: 'second' }),
      loadCanvasAgentThreadAction: async () => ({ messages: [], hasMore: false }),
    },
    'canvas-agent-stop': { stopCanvasAgentTurnAction: async (_canvas: string, id: string) => {
      stoppedId = id;
      finish();
      return { ok: true };
    } },
  };
  for (const [name, actions] of Object.entries(mocks)) {
    const path = require.resolve(`@/presentation/actions/${name}`);
    require.cache[path] = { loaded: true, exports: actions } as NodeModule;
  }
  const { createRoot } = await import('react-dom/client');
  const { CanvasAgentDock } = await import('./canvas-agent-dock');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  const button = (label: string) => {
    const element = Array.from(host.querySelectorAll('button')).find(el =>
      el.textContent === label || el.title === label || el.getAttribute('aria-label') === label);
    assert.ok(element, label);
    return element;
  };
  const click = (label: string) => act(async () => button(label).click());
  const submit = () => act(async () => host.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
  const copy = canvasAgentCopy(false);
  const reruns: string[] = [];
  try {
    const renderDock = (budgetDraft?: { text: string }) => act(async () => root.render(<CanvasAgentDock budgetDraft={budgetDraft} locale="en" canvasId="canvas" side="right"
      initialUndoId="edit" initialMessages={['older', 'edit'].map(id => ({
        id, role: 'assistant', language: 'en', text: '', createdAt: '2026-12-01T00:00:00Z',
        activity: { labels: ['get_node_detail', 'get_node_detail'], startedAt: 1000, finishedAt: 32000 },
        ops: id === 'older' ? [{ kind: 'mark_stale', nodeIds: ['old', 'clip', 'busy'] }] : [{ kind: 'remove_node', nodeId: id }],
      }))} selectedIds={['clip']} contextNodes={[
        { id: 'old', type: 'model', position: { x: 0, y: 0 }, data: { status: 'completed', outputUrl: '/old', staleOutputUrl: '/old' } },
        { id: 'busy', type: 'model', position: { x: 0, y: 0 }, data: { status: 'running', outputUrl: '/busy', staleOutputUrl: '/busy' } },
        { id: 'clip', type: 'model', position: { x: 0, y: 0 }, data: { outputKind: 'video', prompt: 'Ink', outputUrl: 'https://example.org/video' } },
        { id: 'other', type: 'prompt', position: { x: 0, y: 0 }, data: {} },
      ]} contextEdges={[]} contextRefs={[]} contextGroups={[]}
      onContextConsumed={() => {}} onRemoveContext={() => {}} onSideChange={() => {}} runDisabled={false} onRerunNode={async id => { reruns.push(id); }}
      onUndo={async (id, thread) => { assert.deepEqual([id, thread], ['edit', 'default']); return true; }} onConfirmExecution={async () => assert.fail()} onRunAffected={async () => assert.fail()}
      onSendTurn={async (input, _text, progress) => {
        calls.push(input);
        progress?.('get_canvas');
        if (calls.length === 1) await new Promise<void>(resolve => { finish = resolve; });
        return { ok: false, stopped: true, error: 'Stopped' };
      }} />));
    await renderDock();
    const list = () => host.querySelector<HTMLDivElement>('.h-full.space-y-5.overflow-y-auto')!;
    assert.equal(list().scrollTop, 1200);
    assert.equal(host.textContent!.match(/Changes applied/g)?.length, 2);
    assert.equal(host.textContent!.match(/Rollback/g)?.length, 1);
    assert.equal(host.textContent!.match(/Read node details ×2/g)?.length, 2);
    assert.match(host.textContent!, /0:31/);
    assert.equal(Array.from(host.querySelectorAll('button')).filter(b => b.textContent === 'Rerun').length, 1);
    window.confirm = () => false;
    await click('Rerun');
    assert.deepEqual(reruns, []);
    window.confirm = message => /credits/i.test(message ?? '');
    await click('Rerun');
    assert.deepEqual(reruns, ['old']);
    await click('Rollback');
    assert.match(host.textContent!, /Undone/);
    assert.doesNotMatch(host.textContent!, /Rollback/);
    await click('New chat');
    assert.equal(host.querySelector('[aria-label="Assistant mode"]'), null);
    assert.ok(host.textContent?.includes(copy.agentHint));
    await click(copy.starters.video[0]);
    assert.equal(calls.length, 0);
    assert.equal(button('New chat').disabled, true);
    list().scrollTop = 50;
    await act(async () => { list().dispatchEvent(new dom.window.Event('scroll')); });
    await submit();
    assert.equal(list().scrollTop, 1200);
    assert.match(host.textContent!, /Read canvas/);
    await click(copy.stop);
    assert.match(host.textContent!, /Response stopped/);
    assert.equal(stoppedId, calls[0].turnId);
    assert.equal(calls[0].threadId, 'second');
    await click(copy.retry);
    assert.notEqual(calls[1].turnId, stoppedId);
    await click('Edit');
    await click(copy.cancel);
    await click('Edit');
    await submit();
    assert.equal(calls.length, 3);
    for (const input of calls) {
      assert.ok(!('askOnly' in input));
      assert.ok(!('planFirst' in input));
    }
    await click('Skip');
    assert.equal(button('New chat').disabled, false);
    assert.doesNotMatch(host.textContent!, /AI Video Prompt Review/);
    await click('Style Continuity Analysis');
    const input = calls.at(-1)!;
    assert.equal(input.review, 'continuity');
    assert.ok(!('planFirst' in input));
    assert.match(input.text, /^\[node:clip\] /);
    assert.match(input.text, /inspect_output.*continuity=true.*timestamps/);
    assert.doesNotMatch(input.text, /node:other|https:/);
    await click('Skip');
    const previous = calls.length;
    await renderDock({ text: 'Reduce clip costs' });
    assert.equal(calls.length, previous);
    assert.doesNotMatch(host.textContent!, /Plan · approval required/);
    await submit();
    assert.ok(!('planFirst' in calls.at(-1)!));
    assert.equal(calls.at(-1)?.text, 'Reduce clip costs');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
