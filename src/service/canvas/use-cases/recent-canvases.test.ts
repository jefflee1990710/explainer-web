import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { listRecentCanvasOpens, recordCanvasOpen } from './recent-canvases';

const id = new ObjectId();

test('only an authorized canvas opens a per-user history entry, never updating the project', async () => {
  const deps = {
    projects: async () => ({
      findOne: async (filter: unknown, options: unknown) => {
        assert.deepEqual(filter, { _id: id, $or: [{ clerkUserId: 'editor' }, { editorUserIds: 'editor' }] });
        assert.deepEqual(options, { projection: { _id: 1 } });
        return { _id: id };
      },
    }),
    opens: async () => ({
      updateOne: async (filter: unknown, update: { $max: Record<string, Date> }, options: unknown) => {
        assert.deepEqual(filter, { _id: 'editor' });
        const date = update.$max[`opens.${id}`];
        assert.ok(date instanceof Date);
        assert.deepEqual(update, { $max: { [`opens.${id}`]: date } });
        assert.deepEqual(options, { upsert: true });
        writes++;
      },
    }),
  } as unknown as NonNullable<Parameters<typeof recordCanvasOpen>[2]>;
  let writes = 0;
  await recordCanvasOpen('editor', id.toHexString().toUpperCase(), deps);
  assert.equal(writes, 1);
});

test('invalid and inaccessible projects do not touch history', async () => {
  let queries = 0;
  const deps = {
    projects: async () => ({ findOne: async () => { queries++; return null; } }),
    opens: async () => assert.fail('unexpected history access'),
  };
  await recordCanvasOpen('visitor', 'bad.id', deps);
  await recordCanvasOpen('visitor', id.toHexString(), deps);
  assert.equal(queries, 1);
});

test('returns only the requested user’s ISO timestamps or an empty map', async () => {
  const date = new Date('2026-12-21T08:00:00Z');
  const opens = async () => ({
    findOne: async ({ _id }: { _id: string }) => _id === 'owner' ? { _id, opens: { [id.toHexString()]: date } } : null,
  });
  assert.deepEqual(await listRecentCanvasOpens('owner', opens), { [id.toHexString()]: date.toISOString() });
  assert.deepEqual(await listRecentCanvasOpens('editor', opens), {});
});
