import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode, CanvasNodeStatus } from '@/model/canvas';
import { buildNavigator, searchNodes } from './node-navigator';

const node = (id: string, status: CanvasNodeStatus): CanvasNode => ({ id, type: 'model', position: { x: 0, y: 0 }, data: { status, label: 'Beach', prompt: 'Warm sunset', modelId: 'video-v2' } });

test('live work outranks stale previews; idle dependencies are not running', () => {
  const nodes = [node('later','idle'), node('old','completed'), node('bad','failed'), node('next','queued'), node('now','running'), node('done','completed')];
  const index = buildNavigator(nodes, [{ id:'g', title:'Opening', kind:'custom', color:'lime', memberIds:['now','next'], collapsed:true }], new Map([['video-v2','Movie Maker']]), new Set(['old','bad','now','next']), new Set());
  assert.deepEqual(index.rows.map(row => row.status), ['running','queued','failed','outdated','completed','idle']);
  assert.equal(index.statuses.get('group-frame:g'), 'running');
  assert.deepEqual(index.running.map(row => row.id), ['now']);
  for (const term of ['Beach', 'sunSET', 'Opening', 'Movie Maker', 'video-v2', 'now']) {
    assert.deepEqual(searchNodes(index.rows, 'running', term).map(row => row.id), ['now']);
  }
  assert.equal(searchNodes(index.rows, 'all', 'opening').length, 2);
  assert.equal(searchNodes(index.rows, 'all', 'missing').length, 0);
});
