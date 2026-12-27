import test from 'node:test';
import assert from 'node:assert/strict';
import type { ObjectId } from 'mongodb';
import type { CanvasJob } from '@/model/canvas';
import { CANVAS_MILESTONES, WORKFLOW_EVENTS, inferUxEventCategory } from '@/model/ux-event';
import { outputMilestone, recordFirst } from './canvas-milestones';

test('only published generations and rendered sequences count, separately from the legacy counter', () => {
  const job = { status: 'completed', outputKind: 'video', outputUrl: 'mock:private', provider: 'openrouter' } as CanvasJob;
  assert.equal(outputMilestone(job), 'first_video_generated');
  assert.equal(outputMilestone({ ...job, outputKind: 'image' }), 'first_image_generated');
  assert.equal(outputMilestone({ ...job, outputKind: 'audio' }), undefined);
  assert.equal(outputMilestone({ ...job, status: 'failed' }), undefined);
  assert.equal(outputMilestone({ ...job, outputUrl: '' }), undefined);
  assert.equal(outputMilestone({ ...job, provider: 'ffmpeg' }), undefined);
  assert.equal(outputMilestone({ ...job, provider: 'ffmpeg', modelId: 'ffmpeg:sequence' }), 'first_sequence_completed');
  assert.equal(new Set([...CANVAS_MILESTONES, ...WORKFLOW_EVENTS]).size, 10);
  assert.equal(inferUxEventCategory('workflow_insufficient_credit'), 'blocker');
  assert.equal(inferUxEventCategory('topup_after_insufficient_credit'), 'billing');
});

test('one atomic receipt per account/event; only earlier server blocks qualify paid grants', async () => {
  const ids = new Set<string>();
  let blocked = false;
  const at = new Date();
  const collection = (async () => ({
    findOne: async (filter: unknown) => {
      assert.deepEqual(filter, { clerkUserId: 'u', event: 'workflow_insufficient_credit', source: 'server', createdAt: { $lt: at } });
      return blocked ? {} : null;
    },
    updateOne: async ({ _id }: { _id: ObjectId }, update: { $setOnInsert: object; $min: object }, options: object) => {
      assert.deepEqual(options, { upsert: true });
      assert.deepEqual(update.$min, { createdAt: at });
      assert.ok(Object.keys(update.$setOnInsert).every(key => ['event', 'source', 'clerkUserId', 'category', 'path'].includes(key)));
      const before = ids.size;
      ids.add(_id.toHexString());
      return { upsertedCount: ids.size - before };
    },
  })) as unknown as NonNullable<Parameters<typeof recordFirst>[3]>;
  const grant = () => recordFirst('topup_after_insufficient_credit', 'u', at, collection);
  assert.equal(await grant(), false);
  assert.equal(ids.size, 0);
  blocked = true;
  assert.equal((await Promise.all([grant(), grant()])).filter(Boolean).length, 1);
  for (const uid of ['u', 'v']) for (const name of CANVAS_MILESTONES.filter(n => n !== 'topup_after_insufficient_credit')) {
    assert.ok(await recordFirst(name, uid, at, collection));
    assert.equal(await recordFirst(name, uid, at, collection), false);
  }
  assert.equal(ids.size, 11);
  assert.equal(await recordFirst('first_image_generated', 'u', at, async () => { throw Error('offline'); }), false);
});
