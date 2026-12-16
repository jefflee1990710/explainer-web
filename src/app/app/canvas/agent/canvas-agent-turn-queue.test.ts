import assert from 'node:assert/strict';
import test from 'node:test';
import { CanvasAgentTurnQueue } from './canvas-agent-turn-queue';
import type { SendCanvasAgentMessageInput } from '@/presentation/actions/canvas-agent';

const draft = (text: string): SendCanvasAgentMessageInput => ({ canvasId: 'canvas', text, language: 'en', planFirst: true, imageUrls: ['image'], documents: [{url:'pdf', name:'original.pdf'}] });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('serializes complete turns through apply completion and accepts full text resets', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  const finishes: ((ok: boolean) => void)[] = [];
  let stream!: (text: string) => void;
  queue.configure(async (input, onText) => { sent.push(input.text); stream = onText; return new Promise(resolve => finishes.push(resolve)); }, () => true);
  queue.enqueue(draft('first'));
  queue.enqueue(draft('second'));
  await flush();
  assert.deepEqual(sent, ['first']);
  stream('provisional');
  assert.equal(queue.getSnapshot().provisional, 'provisional');
  stream('');
  assert.equal(queue.getSnapshot().provisional, '');
  finishes[0](true);
  await flush();
  assert.deepEqual(sent, ['first', 'second']);
  stream('second reply');
  finishes[1](true);
  await flush();
  stream('late callback');
  assert.equal(queue.getSnapshot().provisional, '');
  assert.equal(queue.getSnapshot().active, null);
});

test('freezes context, attachments and preferences at enqueue and retries without recomposing', async () => {
  const queue = new CanvasAgentTurnQueue();
  const original = draft('request\n<context>once</context>');
  const expected = structuredClone(original);
  const received: SendCanvasAgentMessageInput[] = [];
  let unlocked = false;
  queue.configure(async input => {
    received.push(structuredClone(input));
    input.documents![0].name = 'transport mutation';
    return received.length > 1;
  }, () => unlocked);
  queue.enqueue(original);
  original.text = 'new context'; original.language = 'zh-Hant'; original.planFirst = false;
  original.imageUrls!.push('new image'); original.documents![0].name = 'changed.pdf';
  queue.enqueue(draft('later'));
  unlocked = true;
  queue.kick();
  await flush();
  assert.deepEqual(received, [expected]);
  assert.ok(queue.getSnapshot().failed);
  assert.equal(queue.getSnapshot().waiting.length, 1);
  queue.retry();
  await flush();
  assert.deepEqual(received.slice(0, 2), [expected, expected]);
  assert.equal(received[2].text, 'later');
});

for (const operation of ['undo', 'decision']) test(`resumes after ${operation} unlock and removes waiting items`, async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  let locked = true;
  const run = async (input: SendCanvasAgentMessageInput) => { sent.push(input.text); return true; };
  queue.configure(run, () => !locked);
  queue.enqueue(draft('removed'));
  queue.enqueue(draft('kept'));
  queue.remove(queue.getSnapshot().waiting[0].id);
  await flush();
  assert.deepEqual(sent, []);
  locked = false;
  queue.configure(run, () => !locked);
  await flush();
  assert.deepEqual(sent, ['kept']);
});

test('unmount allows the active request to finish but does not dispatch waiting turns', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  let finish!: (ok: boolean) => void;
  queue.configure(async input => {
    sent.push(input.text);
    return new Promise<boolean>(resolve => { finish = resolve; });
  }, () => true);
  queue.enqueue(draft('active'));
  queue.enqueue(draft('waiting'));
  await flush();
  queue.deactivate();
  finish(true);
  await flush();
  queue.kick();
  assert.deepEqual(sent, ['active']);
  assert.equal(queue.getSnapshot().active, null);
  assert.equal(queue.getSnapshot().waiting[0].input.text, 'waiting');
});

test('unmount before dispatch preserves the reserved turn without sending it', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  const run = async (input: SendCanvasAgentMessageInput) => { sent.push(input.text); return true; };
  queue.configure(run, () => true);
  queue.enqueue(draft('reserved'));
  queue.deactivate();
  await flush();
  assert.deepEqual(sent, []);
  assert.equal(queue.getSnapshot().waiting[0].input.text, 'reserved');
  queue.configure(run, () => true);
  await flush();
  assert.deepEqual(sent, ['reserved']);
});

test('Strict Mode cleanup and setup replay dispatches each turn only once', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  const run = async (input: SendCanvasAgentMessageInput) => { sent.push(input.text); return true; };
  queue.configure(run, () => true);
  queue.enqueue(draft('first'));
  queue.enqueue(draft('second'));
  queue.deactivate();
  queue.configure(run, () => true);
  await flush();
  assert.deepEqual(sent, ['first', 'second']);
  assert.equal(queue.getSnapshot().waiting.length, 0);
});

test('thrown turn pauses all later turns until explicit retry', async () => {
  const queue = new CanvasAgentTurnQueue();
  let attempts = 0;
  queue.configure(async () => { attempts++; throw new Error('offline'); }, () => true);
  queue.enqueue(draft('failed'));
  queue.enqueue(draft('waiting'));
  await flush();
  queue.kick();
  assert.equal(attempts, 1);
  assert.equal(queue.getSnapshot().failed?.input.text, 'failed');
  assert.equal(queue.getSnapshot().waiting[0].input.text, 'waiting');
});

test('skip drops only the failure and respects the workspace lock and FIFO order', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: string[] = [];
  let unlocked = true;
  queue.configure(async input => { sent.push(input.text); return input.text !== 'failed'; }, () => unlocked);
  for (const text of ['failed','next','last']) queue.enqueue(draft(text));
  await flush();
  unlocked = false;
  assert.equal(queue.skip(), true);
  assert.equal(queue.skip(), false);
  assert.equal(queue.replaceFailed(draft('stale')), false);
  assert.equal(queue.getSnapshot().failed, null);
  assert.deepEqual(sent, ['failed']);
  unlocked = true;
  queue.kick();
  await flush();
  assert.deepEqual(sent, ['failed','next','last']);
});

test('edited failure keeps its place, ignores late text and retries the frozen replacement', async () => {
  const queue = new CanvasAgentTurnQueue();
  const sent: SendCanvasAgentMessageInput[] = [];
  let late!: (text: string) => void;
  queue.configure(async (input, onText) => {
    sent.push(input);
    if (sent.length === 1) late = onText;
    return sent.length > 2;
  }, () => true);
  queue.enqueue(draft('failed'));
  queue.enqueue(draft('later'));
  await flush();
  const id = queue.getSnapshot().failed!.id;
  assert.equal(queue.replaceFailed({...draft('wrong'), canvasId:'other'}), false);
  const edited = draft('edited');
  assert.equal(queue.replaceFailed(edited), true);
  edited.documents![0].name = 'mutated';
  late('stale');
  assert.equal(queue.getSnapshot().provisional, '');
  await flush();
  assert.equal(queue.getSnapshot().failed?.id, id);
  assert.equal(queue.getSnapshot().waiting.length, 1);
  queue.retry();
  await flush();
  assert.deepEqual(sent, ['failed','edited','edited','later'].map(draft));
});
