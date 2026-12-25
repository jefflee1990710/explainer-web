// Server-rendered component tests use Node's test runner, not client-side imports.
/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ImageReferenceRoles } from './image-reference-roles';
import type { ModelNodeCardView } from './model-node-card-view';

const longLabel = '兩歲小男孩角色設計（日系寫實動漫風藍圖）'.repeat(4);
const view = {
  id: 'image',
  nodes: [{ id: 'source', data: { label: longLabel } }],
  edges: [{ id: 'ref', source: 'source', target: 'image', targetHandle: 'refImages' }],
  toolParams: {},
  isZh: false,
  isBusy: false,
  isFlowRunning: false,
} as unknown as ModelNodeCardView;

it('constrains long reference labels and keeps role controls aligned inside the card', () => {
  const dom = new JSDOM(renderToStaticMarkup(<ImageReferenceRoles {...view} />));
  const fieldset = dom.window.document.querySelector('fieldset')!;
  assert.ok(fieldset.classList.contains('min-w-0'));
  assert.ok(fieldset.classList.contains('w-full'));
  const row = fieldset.querySelector('label')!;
  assert.ok(row.classList.contains('grid-cols-[minmax(0,1fr)_104px]'));
  assert.equal(row.querySelector('span')?.title, longLabel);
  assert.ok(row.querySelector('span')?.classList.contains('truncate'));
  assert.ok(row.querySelector('select')?.classList.contains('min-w-0'));
  assert.ok(row.querySelector('select')?.classList.contains('w-full'));
  assert.equal(row.querySelectorAll('option').length, 5);
  dom.window.close();
});

it('preserves saved roles, busy locking and stale-reference reset', () => {
  const dom = new JSDOM(renderToStaticMarkup(<ImageReferenceRoles {...view}
    isBusy toolParams={{ imageReferenceRoles: { source: 'character', removed: 'style' } }} />));
  const fieldset = dom.window.document.querySelector('fieldset')!;
  assert.equal(fieldset.disabled, true);
  assert.equal(fieldset.querySelector('select')?.value, 'character');
  assert.match(fieldset.querySelector('button')?.textContent ?? '', /Reset roles/);
  dom.window.close();
});
