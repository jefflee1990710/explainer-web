import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientSession } from 'mongodb';
import { withTurnControl, stopTurn, turnKey } from './turn-control';
import { runCanvasAgentTurn } from './loop';
import { createCanvasAgentReplyStream } from './reply-stream';

test('Ask exposes only read tools and never creates an execution request or repairs the graph', async () => {
  const result = await runCanvasAgentTurn({ language: 'en', message: 'edit and run', history: [],
    nodes: [], edges: [], catalog: [], assets: [], askOnly: true, planFirst: true,
    generate: async ({ tools }) => {
      assert.deepEqual(Object.keys(tools ?? {}).sort(), ['analyze_audio', 'analyze_reference_video', 'browse_webpage', 'canvas_history_diff', 'compare_media',
        'estimate_workflow_cost', 'evaluate_generation', 'extract_video_frames', 'get_canvas', 'get_execution_status',
        'get_node_detail', 'inspect_output', 'list_assets', 'list_models', 'read_scdl', 'read_transcript',
        'search_prompt_library', 'search_stock_media', 'validate_workflow', 'verify_canvas_changes', 'web_fetch', 'web_search']);
      return { text: 'Read only', endedOnToolCalls: false };
    } });
  assert.deepEqual(result.ops, []);
  assert.equal(result.executionRequest, undefined);
});

test('progress flushes preceding text and preserves the stopped result', async () => {
  const reader = createCanvasAgentReplyStream(async (text, progress) => {
    text('draft'); progress('get_canvas');
    return { ok: false, stopped: true };
  }).getReader();
  assert.deepEqual((await reader.read()).value, { type: 'text', text: 'draft' });
  assert.deepEqual((await reader.read()).value, { type: 'progress', label: 'get_canvas' });
  assert.deepEqual((await reader.read()).value, { type: 'result', result: { ok: false, stopped: true } });
});

// Simulate one persisted turn shared by independent requests.
function store() {
  let state: string | undefined;
  const duplicate = { code: 11000 };
  return {
    async insertOne() { if (state) throw duplicate; state = 'running'; },
    async findOne(filter: { state: string }) { return state === filter.state ? { state } : null; },
    async deleteOne() { if (state === 'running') state = undefined; },
    async updateOne(filter: { state: unknown }, update: { $set: { state: string } }, options?: { upsert?: boolean }) {
      if (filter.state === 'running' ? state !== 'running' : state === 'committed') {
        if (options?.upsert) throw duplicate;
        return { matchedCount: 0 };
      }
      state = update.$set.state;
      return { matchedCount: 1 };
    },
  } as unknown as NonNullable<Parameters<typeof stopTurn>[1]>;
}
const stopped = { ok: false, stopped: true, error: 'Stopped' };
test('Stop before startup prevents model work and is scoped to user and canvas', async () => {
  const canvas = 'a'.repeat(24), db = store();
  assert.notEqual(turnKey('a', canvas, 'turn'), turnKey('b', canvas, 'turn'));
  await stopTurn('id', db);
  assert.deepEqual(await withTurnControl('id', async () => assert.fail(), db), stopped);
});
test('Stop immediately before a mutation wins even before polling', async () => {
  const db = store();
  assert.deepEqual(await withTurnControl('id', async control => {
    await stopTurn('id', db);
    await control.commit({} as ClientSession);
    assert.fail('mutation must not run');
  }, db), stopped);
});
test('a late Stop cannot report a committed turn as stopped', async () => {
  const db = store();
  await withTurnControl('id', async control => control.commit({} as ClientSession), db);
  assert.equal((await stopTurn('id', db)).ok, false);
});
test('persisted Stop aborts in-flight work', { timeout: 5000 }, async () => {
  const db = store();
  assert.deepEqual(await withTurnControl('id', async ({ signal }) => {
    await stopTurn('id', db);
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  }, db), stopped);
});
