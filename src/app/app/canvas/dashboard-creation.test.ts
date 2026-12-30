import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dashboardStarters } from '@/service/canvas/core/starter-cards';
import { CanvasDashboardStarters } from './canvas-dashboard-starters';
import { createOnce } from './dashboard-creation';

const cards = dashboardStarters();
for (const creating of [null, 'blank', 'ai-images', 'first-video'] as const) {
  test(`dashboard cards reflect the shared creation state: ${creating}`, () => {
    const html = renderToStaticMarkup(createElement(CanvasDashboardStarters, {
      cards, empty: false, verifyWelcome: false, isZh: true, creating, create: () => {},
    }));
    assert.doesNotMatch(html, /\?template=/);
    assert.match(html, /overflow-x-auto/);
    assert.match(html, /w-\[220px\] shrink-0/);
    const buttons = html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
    assert.equal(buttons.length, cards.length);
    cards.forEach((card, i) => {
      assert.equal(buttons[i].includes('disabled=""'), creating !== null);
      assert.equal(buttons[i].includes('aria-busy="true"'), creating === card.id);
      assert.equal(buttons[i].includes('建立中…'), creating === card.id);
    });
  });
}

for (const entry of ['ai-images', 'first-video', 'blank'] as const) {
  test(`${entry} locks all entries synchronously through navigation`, async () => {
    const lock = { current: false };
    const events: string[] = [];
    let resolve!: (id: string) => void;
    const request = new Promise<string>(done => { resolve = done; });
    const start = (key: typeof entry) => createOnce(lock, key,
      value => events.push(`busy:${value}`),
      async () => { events.push(`create:${key}`); return request; },
      id => events.push(`open:${id}`));
    const pending = start(entry);
    assert.deepEqual(events, [`busy:${entry}`, `create:${entry}`]);
    await Promise.all([start(entry), start('blank'), start('first-video'), start('ai-images')]);
    resolve('project');
    await pending;
    // router.push returns before the editor has mounted.
    await start('blank');
    assert.deepEqual(events, [`busy:${entry}`, `create:${entry}`, 'open:project']);
  });
}

test('a rejected or unavailable template unlocks for a new attempt', async () => {
  const lock = { current: false };
  const events: unknown[] = [];
  const start = (request: () => Promise<string | undefined>) => createOnce(lock, 'ai-images',
    value => events.push(value), request, id => events.push(id));
  await assert.rejects(start(async () => { throw new Error('offline'); }));
  await assert.rejects(start(async () => undefined));
  await start(async () => 'project');
  assert.deepEqual(events, ['ai-images', null, 'ai-images', null, 'ai-images', 'project']);
});
