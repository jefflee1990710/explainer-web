import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { CanvasAgentThread } from '@/model/canvas';
import { clearCanvasAgentMessages, listCanvasAgentMessages, readCreativeContext } from './history';
import { messageThreadFilter, threadUndoId } from './thread-scope';
import { listPinnedCanvasAgentMessages, setCanvasAgentMessagePinned, createCanvasAgentThread, listCanvasAgentThreads, loadCanvasAgentThread, requireAgentThread, updateCanvasAgentThread, type threadDeps } from './threads';
import { resolveProposal, type proposalDeps } from './resolve-proposal';
import { confirmCanvasAgentExecution, type executionConfirmDeps } from './execution-confirmation';

const canvasId = new ObjectId();
const id = String(canvasId);
const user = 'member';
const scope = { canvasId, clerkUserId: user };
const threadId = String(new ObjectId());
const project = { _id: canvasId, clerkUserId: 'owner', agentUndo: { threadId, userId: user, messageId: 'last', delta: { nodes: [], groups: [], edges: [] } } };

function fixture() {
  const rows: CanvasAgentThread[] = [];
  const deps = {
    projects: async () => ({ findOne: async (filter: unknown) => {
      assert.deepEqual(filter, { _id: canvasId, $or: [{ clerkUserId: user }, { editorUserIds: user }] });
      return project;
    } }),
    threads: async () => ({
      find: (filter: unknown) => { assert.deepEqual(filter, scope); return { toArray: () => [...rows] }; },
      findOne: (filter: typeof scope & {threadId: string}) => {
        assert.deepEqual(filter, { ...scope, threadId: filter.threadId });
        return rows.find(row => row.threadId === filter.threadId);
      },
      insertOne: (row: CanvasAgentThread) => { rows.push(row); },
      updateOne: (filter: typeof scope & {threadId: string}, update: { $set: Partial<CanvasAgentThread> }, options: {upsert: boolean}) => {
        assert.deepEqual(filter, { ...scope, threadId: filter.threadId });
        assert.equal(options.upsert, filter.threadId === 'default');
        const row = rows.find(t => t.threadId === filter.threadId);
        if (row) Object.assign(row, update.$set);
        return { matchedCount: Number(Boolean(row)) };
      },
    }),
    messages: async () => ({ aggregate: (pipeline: unknown[]) => {
      assert.deepEqual(pipeline[0], { $match: scope });
      const searching = JSON.stringify(pipeline).includes('$regexMatch');
      if (searching) assert.ok(JSON.stringify(pipeline).includes(JSON.stringify('a\\.\\*')));
      return { toArray: () => [{ _id: 'default', first: 'Old chat', last: 'Latest reply', updatedAt: new Date(Date.now()+1000),
        hit: searching ? [new Date(), 'An older A.* match'] : null }] };
    } }),
  } as unknown as typeof threadDeps;
  return { rows, deps };
}

test('empty threads persist, auto-title legacy chats, and pin ahead of recent activity', async () => {
  const { deps, rows } = fixture();
  const created = await createCanvasAgentThread(user, id, deps);
  assert.equal(rows[0].threadId, created.id);
  assert.equal(await requireAgentThread(user, canvasId, created.id, deps), created.id);
  await updateCanvasAgentThread(user, id, created.id, { title: '  Notes  ' }, deps);
  await updateCanvasAgentThread(user, id, created.id, { pinned: true }, deps);
  const list = await listCanvasAgentThreads(user, id, '', deps);
  assert.deepEqual(list.map(t => t.title), ['Notes', 'Old chat']);
  await updateCanvasAgentThread(user, id, created.id, { pinned: false }, deps);
  assert.equal((await listCanvasAgentThreads(user, id, '', deps))[0].id, 'default');
  const results = await listCanvasAgentThreads(user, id, 'A.*', deps);
  assert.deepEqual(results.map(row => row.preview), ['An older A.* match']);
});

test('invalid, missing and revoked scopes cannot create or mutate chats', async () => {
  const { deps } = fixture();
  assert.throws(() => messageThreadFilter({ $ne: true } as never));
  await assert.rejects(updateCanvasAgentThread(user, id, 'default', { title: ' ' }, deps));
  await assert.rejects(updateCanvasAgentThread(user, id, 'default', { pinned: 1 as never }, deps));
  await assert.rejects(updateCanvasAgentThread(user, id, threadId, { pinned: true }, deps));
  await assert.rejects(loadCanvasAgentThread(user, id, threadId, deps));
  await assert.rejects(listCanvasAgentThreads(user, id, 'a'.repeat(201), deps));
  deps.projects = async () => ({ findOne: async () => null }) as never;
  await assert.rejects(createCanvasAgentThread(user, id, deps), /unavailable/);
});

test('history, clear, memory, plan and undo are personal and thread-scoped', async () => {
  assert.deepEqual(messageThreadFilter(), { threadId: { $exists: false } });
  assert.deepEqual(messageThreadFilter('default'), messageThreadFilter());
  assert.equal(threadUndoId(project, user, 'default'), undefined);
  assert.equal(threadUndoId(project, 'owner', threadId), undefined);
  assert.equal(threadUndoId(project, user, threadId), 'last');
  const filters: Array<Record<string, unknown>> = [];
  const collection = {
    find(filter: Record<string, unknown>) { filters.push(filter); return this; },
    sort() { return this; }, limit() { return this; }, toArray: () => [],
    findOne(filter: Record<string, unknown>) { filters.push(filter); return null; },
    deleteMany(filter: Record<string, unknown>) { filters.push(filter); },
  };
  const deps = { canAccess: async () => true, messages: async () => collection as never };
  await listCanvasAgentMessages(user, id, 10, deps, threadId);
  await clearCanvasAgentMessages(user, id, deps, threadId);
  await readCreativeContext(user, canvasId, deps.messages, threadId);
  assert.equal(filters.length, 4);
  for (const filter of filters) assert.deepEqual(filter, { ...filter, ...scope, threadId });
});

test('proposal and quote lookup reject messages outside the selected thread before side effects', async () => {
  const messageId = String(new ObjectId());
  let attempts = 0;
  const deps = {
    messages: async () => ({ findOne: (filter: Record<string, unknown>) => {
      assert.deepEqual(filter, { ...filter, ...scope, threadId, _id: new ObjectId(messageId) });
      attempts++;
      return null;
    } }),
    client: async () => ({ withSession: (fn: CallableFunction) => fn({ withTransaction: (cb: CallableFunction) => cb() }) }),
    projects: async () => ({ findOne: async () => project }),
  };
  assert.equal((await resolveProposal(user, id, { messageId, selected: [0] }, deps as unknown as typeof proposalDeps, undefined, threadId)).ok, false);
  assert.equal((await confirmCanvasAgentExecution(user, id, messageId, 'quote', deps as unknown as typeof executionConfirmDeps, threadId)).ok, false);
  assert.equal(attempts, 2);
});


test('pins cover older pages, respect ownership and disappear with the underlying messages', async () => {
  const { deps } = fixture();
  const _id = new ObjectId();
  let pinnedAt: Date | undefined;
  let cleared = false;
  const collection = {
    updateOne(filter: unknown, patch: { $set?: { pinnedAt: Date }; $unset?: { pinnedAt: string } }) {
      assert.deepEqual(filter, { ...scope, threadId, _id });
      if (cleared) return { matchedCount: 0 };
      if (!patch.$set) assert.deepEqual(patch.$unset, { pinnedAt: '' });
      pinnedAt = patch.$set?.pinnedAt;
      return { matchedCount: 1 };
    },
    find(filter: unknown) {
      assert.deepEqual(filter, { ...scope, threadId, pinnedAt: { $exists: true } });
      return this;
    },
    sort(order: unknown) { assert.deepEqual(order, { pinnedAt: -1, _id: -1 }); return this; },
    toArray: () => !cleared && pinnedAt ? [{ ...scope, threadId, _id, pinnedAt, language: 'en', createdAt: new Date(0), role: 'assistant', text: 'older', memory: { voice: 'private' } }] : [],
    deleteMany(filter: unknown) { assert.deepEqual(filter, { ...scope, threadId }); cleared = true; },
  };
  deps.messages = async () => collection as never;
  const pin = (value: boolean) => setCanvasAgentMessagePinned(user, id, threadId, String(_id), value, deps);
  const list = () => listPinnedCanvasAgentMessages(user, id, threadId, deps);
  const saved = await pin(true);
  const [older] = await list();
  assert.ok(saved.pinnedAt);
  assert.equal(older.pinnedAt, saved.pinnedAt);
  assert.equal(older.text, 'older');
  assert.doesNotMatch(JSON.stringify(older), /private/);
  assert.equal((await pin(false)).pinnedAt, null);
  assert.deepEqual(await list(), []);
  await pin(true);
  await clearCanvasAgentMessages(user, id, { canAccess: async () => true, messages: deps.messages }, threadId);
  assert.deepEqual(await list(), []);
  await assert.rejects(pin(true), /unavailable/);
  await assert.rejects(pin(1 as never), /Invalid/);
  deps.projects = async () => ({ findOne: async () => null }) as never;
  await assert.rejects(list(), /unavailable/);
  await assert.rejects(pin(true), /unavailable/);
});
