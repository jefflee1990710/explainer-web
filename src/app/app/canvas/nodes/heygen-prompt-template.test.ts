import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement, Fragment, useState } from 'react';
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { PromptTemplatePicker } from './prompt-template-picker';
import { supportsAvatarTemplates } from '@/service/canvas/core/prompt-templates';
import { WiredPromptField } from './wired-prompt-field';

test('HeyGen avatar slugs stay identifiable, but templates are not shown on those nodes', () => {
  for (const slug of ['avatar-iv','heygen-avatar-6','heygen-avatar-6-turbo']) {
    assert.ok(supportsAvatarTemplates(`heygen/${slug}`));
  }
  assert.equal(supportsAvatarTemplates('heygen/heygen-video-1'), false);
});

test('select, customize, cancel replacement and restore a motion prompt', async () => {
  const dom = new JSDOM('<main></main>');
  Object.assign(globalThis, {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true});
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main')!);
  function Card() {
    const [text, edit] = useState('');
    const [preset, select] = useState('');
    return createElement(Fragment, null,
      createElement(PromptTemplatePicker, { kind: 'avatar', isZh:false, disabled:false, text, preset, wired:false,
        onApply: (prompt, key) => { edit(prompt); select(key); } }),
      createElement(WiredPromptField, { inline:true, isZh:false, wired:false, value:text, onEdit:edit, onOpenEditor:() => {} }),
    );
  }
  try {
    await act(async () => root.render(createElement(Card)));
    const menu = document.querySelector('select')!;
    const field = document.querySelector('textarea')!;
    const choose = (key: string) => act(async () => {
      menu.value = key;
      menu.dispatchEvent(new window.Event('change', {bubbles:true}));
    });
    await choose('walk');
    assert.match(field.value, /Walk slowly/);
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value')!.set!.call(field,'My prompt');
      field.dispatchEvent(new window.Event('input',{bubbles:true}));
    });
    window.confirm = () => false;
    await choose('turn');
    assert.equal(field.value,'My prompt');
    assert.equal(menu.value,'walk');
    window.confirm = () => true;
    await act(async () => document.querySelector<HTMLButtonElement>('button')!.click());
    assert.match(field.value,/Walk slowly/);
    await choose('turn');
    assert.match(field.value,/left/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
