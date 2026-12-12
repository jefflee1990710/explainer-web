import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { adjacentReference, paintReferences, readReferenceText, referenceSelection, setReferenceSelection } from './canvas-reference-editor';

test('groups, unknown references, duplicate names, and multiline selections round trip IDs', () => {
  const dom = new JSDOM('<div id="editor"></div>');
  Object.assign(globalThis, { window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement });
  try {
    const field = document.getElementById('editor')!;
    const text = '[group:g1]\n[node:n1] [node:n2] [node:deleted]';
    paintReferences(field,text,(kind,id) => kind === 'group' ? 'Scene one' : id === 'deleted' ? id : 'Same name');
    assert.equal(field.textContent,'Scene one\nSame name Same name deleted');
    assert.equal(readReferenceText(field),text);
    for (const offset of [0,10,11,20,21,text.length]) {
      setReferenceSelection(field,offset);
      assert.deepEqual(referenceSelection(field),{start:offset,end:offset});
    }
    setReferenceSelection(field,11,20);
    assert.deepEqual(referenceSelection(field),{start:11,end:20});
    assert.equal(adjacentReference(text,11,false)?.[0],'[node:n1]');
    assert.equal(adjacentReference(text,20,true)?.[0],'[node:n1]');
    assert.equal(adjacentReference(text,12,true),undefined);
    field.innerHTML = 'First<div>Second</div><div>Third<br>Fourth</div>';
    assert.equal(readReferenceText(field),'First\nSecond\nThird\nFourth');
  } finally { dom.window.close(); }
});
