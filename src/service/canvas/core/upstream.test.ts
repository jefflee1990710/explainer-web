import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { upstreamRunState } from './upstream';

const source = (id: string, data: CanvasNodeData): CanvasNode => ({ id, type: 'model', position: { x: 0, y: 0 }, data });
const stale = source('a', { status: 'completed', outputUrl: 'a.png', staleOutputUrl: 'a.png' });
const edges = ['a', 'b'].map(id => ({ id, source: id, target: 'child', sourceHandle: 'output', targetHandle: 'image' }));

it('offers only the outdated versions, not fresh inputs or unrelated nodes', () => {
  const fresh = source('b', { outputUrl: 'new.png' });
  assert.deepEqual(upstreamRunState([stale, fresh], edges, 'child'), [{ id: 'a', outputUrl: 'a.png' }]);
  assert.deepEqual(upstreamRunState([stale, fresh], edges, 'other'), []);
  assert.equal(upstreamRunState([stale, fresh], edges, 'child', new Set(['b'])), null);
});

it('compares versions independently of canvas node order', () => {
  const other = source('b', { outputUrl: 'b.png', staleOutputUrl: 'b.png' });
  assert.deepEqual(upstreamRunState([other, stale], edges, 'child'), upstreamRunState([stale, other], edges, 'child'));
});

it('requires media on media wires, even when old text remains', () => {
  assert.equal(upstreamRunState([stale, source('b', { text: 'old' })], edges, 'child'), null);
  assert.equal(upstreamRunState([stale, { ...source('b', {}), type: 'media' }], edges, 'child'), null);
});

it('requires an actual audio file for a sequence even when old text remains', () => {
  const audio = [{ ...edges[0], targetHandle: 'audios' }];
  assert.equal(upstreamRunState([source('a', { status: 'completed', text: 'old' })], audio, 'child'), null);
});

it('waits when even one wired source is missing, cleared, busy or failed', () => {
  for (const data of [{}, { staleOutputUrl: 'old.png', text: 'old' }, ...(['queued','running','failed'] as const).map(status => ({ ...stale.data, status }))]) {
    assert.equal(upstreamRunState([stale, source('b', data)], edges, 'child'), null);
  }
});
