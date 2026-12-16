import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvasAgentReplyStream } from './reply-stream';

test('draft text arrives before the committed result and final text is flushed', async () => {
  let finish!: (result: string) => void;
  const stream = createCanvasAgentReplyStream<string>(onText => {
    onText('Hello');
    return new Promise(resolve => { finish = resolve; });
  });
  const reader = stream.getReader();
  assert.deepEqual((await reader.read()).value, { type: 'text', text: 'Hello' });
  finish('Saved');
  assert.deepEqual((await reader.read()).value, { type: 'result', result: 'Saved' });
  assert.equal((await reader.read()).done, true);
});

test('a fast reply coalesces drafts but never drops its terminal result', async () => {
  const reader = createCanvasAgentReplyStream(async onText => {
    onText('a'); onText('ab'); onText(''); onText('final');
    return { ok: true };
  }).getReader();
  assert.deepEqual((await reader.read()).value, { type: 'text', text: 'final' });
  assert.deepEqual((await reader.read()).value, { type: 'result', result: { ok: true } });
  assert.equal((await reader.read()).done, true);
});

test('cancelled preview consumers do not replay or interrupt committed work', async () => {
  let finish!: () => void;
  let completed = false;
  const stream = createCanvasAgentReplyStream(async onText => {
    onText('draft');
    await new Promise<void>(resolve => { finish = resolve; });
    onText('done');
    completed = true;
    return 'saved';
  });
  await stream.cancel();
  finish();
  await Promise.resolve();
  assert.equal(completed, true);
});

test('turn failures reject the stream without a success result', async () => {
  const reader = createCanvasAgentReplyStream(async () => { throw new Error('failed'); }).getReader();
  await assert.rejects(reader.read(), /failed/);
});
