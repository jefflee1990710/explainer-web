import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uxEventSchema, inferUxEventCategory } from '@/model/ux-event';
import { CreditOptions } from './canvas-credit-options';

test('Canvas funnel names pass the persisted event schema without private metadata', () => {
  for (const event of ['canvas_created', 'node_added', 'assistant_opened', 'assistant_first_message', 'run_clicked', 'run_blocked_missing_input', 'run_blocked_insufficient_credits', 'first_generation_completed', 'begin_checkout']) {
    const result = uxEventSchema.parse({ event, category: inferUxEventCategory(event), source: 'client', createdAt: new Date() });
    assert.equal(result.event, event);
    assert.equal(result.params, undefined);
  }
});

test('credit links preserve the editor; show only applicable cost controls', () => {
  const props = { isZh: false, cost: '$1', balance: '$0' };
  const html = renderToStaticMarkup(<CreditOptions {...props} />);
  assert.match(html, /href="\/app\/usage"/);
  assert.match(html, /href="\/free-trial"/);
  assert.doesNotMatch(html, /<button/);
  const duration = { value: '5', min: '4' } as HTMLInputElement;
  const model = {} as HTMLElement;
  assert.match(renderToStaticMarkup(<CreditOptions {...props} duration={duration} model={model} />), /Compare cheaper models.*Shorten duration/);
  duration.value = '4';
  assert.doesNotMatch(renderToStaticMarkup(<CreditOptions {...props} duration={duration} />), /Shorten duration/);
});
