import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { resourceFilter } from '@/dao/canvas-resources';
import { listCanvasResources } from './list-resources';

const updatedAt = new Date('2026-12-20T08:00:00Z');
const input = { kind: 'all', query: '' } as const;

test('resource search keeps the session owner, completion status and media restrictions', () => {
  const filter = resourceFilter('mine', { ...input, matchingModelIds: [] });
  assert.deepEqual(filter, {
    clerkUserId: 'mine', status: 'completed', outputKind: { $in: ['image', 'video', 'audio'] }, outputUrl: /^https?:\/\/\S+$/i,
  });
});

test('search is literal and pagination breaks timestamp ties without overriding search', () => {
  const id = new ObjectId();
  const filter = resourceFilter('mine', { kind: 'audio', query: 'A.*', matchingModelIds: [], cursor: { updatedAt: updatedAt.toISOString(), id: id.toHexString() } });
  assert.equal(filter.outputKind, 'audio');
  const regex = filter.$or?.[0]['inputSnapshot.prompt'];
  assert.ok(regex instanceof RegExp && regex.test('a.*') && !regex.test('abc'));
  assert.deepEqual(filter.$and, [{ $or: [{ updatedAt: { $lt: updatedAt } }, { updatedAt, _id: { $lt: id } }] }]);
});

test('only the returned rows determine the cursor and no job internals leak', async () => {
  const rows = Array.from({ length: 25 }, () => ({ _id: new ObjectId(), updatedAt, outputKind: 'image' as const,
    modelId: 'unknown:model', outputUrl: 'https://example.com/image.png', prompt: '  ', privateField: 'hidden' }));
  const page = await listCanvasResources('mine', { ...input, clerkUserId: 'other' } as typeof input, async (owner, search, limit) => {
    assert.equal(owner, 'mine');
    assert.equal(limit, 25);
    assert.ok(!('clerkUserId' in search));
    return rows;
  });
  assert.equal(page.items.length, 24);
  assert.equal(page.items[0].title, 'unknown:model');
  assert.ok(!('privateField' in page.items[0]));
  assert.deepEqual(page.nextCursor, { id: rows[23]._id.toHexString(), updatedAt: updatedAt.toISOString() });
  const last = await listCanvasResources('mine', input, async () => rows.slice(0, 24));
  assert.equal(last.nextCursor, undefined);
});

test('invalid requests are rejected before accessing MongoDB', async () => {
  let called = false;
  for (const invalid of [{ kind: 'text' }, { query: 'x'.repeat(201) }, { cursor: { id: 'bad', updatedAt: 'bad' } }]) {
    await assert.rejects(listCanvasResources('mine', { ...input, ...invalid } as typeof input, async () => { called = true; return []; }));
  }
  assert.equal(called, false);
});
