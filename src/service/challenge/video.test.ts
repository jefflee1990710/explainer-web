import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleVideo } from './video';

const video = { clerkUserId: 'me', status: 'completed', outputKind: 'video', outputUrl: 'https://sample.public.blob.vercel-storage.com/movie.mp4', modelId: 'openrouter:meta/muse-video-2', createdAt: new Date(100), chargedUsd: 1 } as const;

test('only completed owned generation jobs in the contest window qualify', () => {
  assert.equal(eligibleVideo(video, 'me', 100, 200), true);
  assert.equal(eligibleVideo(video, 'other', 100, 200), false);
  assert.equal(eligibleVideo(video, 'me', 0, 100), false);
  for (const patch of [{ chargedUsd: 1.0001 }, { refundedUsd: 1 }, { modelId: 'ffmpeg:trim' }, { outputUrl: 'https://example.com/upload.mp4' }, { status: 'failed' }, { outputKind: 'image' }] as const) {
    assert.equal(eligibleVideo({ ...video, ...patch }, 'me', 100, 200), false);
  }
});
