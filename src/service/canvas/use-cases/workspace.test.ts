import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { referencedCharacterIds, readAgentPage } from './workspace';

test('collects direct, tool and group references only once', () => {
  const ids = [new ObjectId(), new ObjectId(), new ObjectId()].map(String);
  const graph = {
    nodes: [{ data: { characterId: ids[0], toolParams: { characterId: ids[1] } } },
      { data: { characterId: ids[0] } }, { data: { characterId: 'invalid' } }],
    groups: [{ params: { characterId: ids[2] } }],
  } as CanvasProject;
  assert.deepEqual(referencedCharacterIds(graph).map(String), ids);
});

test('personal history uses a strict time/id cursor and one lookahead row', async () => {
  const canvasId = new ObjectId();
  const createdAt = new Date();
  const rows = Array.from({ length: 21 }, () => ({ _id: new ObjectId(), createdAt, text: 'text', role: 'user', language: 'en' })).reverse();
  const cursor = { id: String(new ObjectId()), createdAt: createdAt.toISOString() };
  const collection = {
    find(filter: unknown) {
      assert.deepEqual(filter, { canvasId, clerkUserId: 'me', threadId: { $exists: false }, $or: [
        { createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: new ObjectId(cursor.id) } },
      ] });
      return this;
    },
    sort(order: unknown) { assert.deepEqual(order, { createdAt: -1, _id: -1 }); return this; },
    limit(n: number) { assert.equal(n, 21); return this; },
    async toArray() { return rows; },
  };
  const page = await readAgentPage('me', canvasId, cursor, async () => collection as never);
  assert.equal(page.hasMore, true);
  assert.deepEqual(page.messages.map(m => m.id), rows.slice(0, 20).reverse().map(m => String(m._id)));
  rows.pop();
  assert.equal((await readAgentPage('me', canvasId, cursor, async () => collection as never)).hasMore, false);
});
