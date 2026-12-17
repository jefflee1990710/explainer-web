import test from 'node:test';
import assert from 'node:assert/strict';
import { completedReviewTargets } from './completed-review-targets';
import type { CanvasNode } from '@/model/canvas';

test('review waits for all new jobs and skips old previews, failed runs and text', () => {
  const before = new Map([['writer','old'],['clip','old']]);
  const nodes: CanvasNode[] = ['writer','clip'].map(id => ({id,type:'model',position:{x:0,y:0},data:{
    lastJobId:'old',status:'completed',outputKind:id==='writer'?'text':'video',outputUrl:'https://example.com/test',
  }}));
  nodes[0].data.lastJobId='fresh';
  assert.equal(completedReviewTargets(before,nodes),null);
  nodes[1].data.lastJobId='fresh';
  assert.deepEqual(completedReviewTargets(before,nodes),['clip']);
  nodes[1].data.status='failed';
  assert.deepEqual(completedReviewTargets(before,nodes),[]);
});
