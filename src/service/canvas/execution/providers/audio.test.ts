import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ObjectId } from 'mongodb';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { googleProvider } from './google';
import { argolinkProvider } from './argolink';
import type { CanvasDispatchContext } from './types';

function context(modelId: string) {
  const spec = findCanvasModel(modelId)!;
  const calls: string[] = [];
  const generated = { data: new Uint8Array([1, 2]), mimeType: 'audio/mpeg', billedSeconds: 11 };
  const ctx = {
    spec,
    inputs: { prompt: ' gentle piano ', refImages: [], videos: [] },
    initialJob: { _id: new ObjectId(), canvasId: new ObjectId(), nodeId: 'music', clerkUserId: 'u', chargedUsd: spec.basePriceUsd },
    clerkUserId: 'u', jobIdHex: 'job',
    resolved: {
      generateGoogleStudioMusic: async (input: { model: string; prompt: string }) => {
        assert.equal(input.model, spec.providerModelId);
        assert.equal(input.prompt, 'gentle piano'); calls.push('google'); return generated;
      },
      generateArgolinkAudio: async () => { calls.push('argolink'); return generated; },
      persistAudio: async (_data: Uint8Array, path: string, mime: string) => {
        assert.equal(path, 'canvas/u/job.mp3'); assert.equal(mime, 'audio/mpeg');
        calls.push('persist'); return 'https://blob/audio.mp3';
      },
      settleCanvasAudioCharge: async (_job: unknown, cost: number) => {
        assert.equal(cost, 0.0396); calls.push('settle'); return 'spend';
      },
      updateCanvasNodeState: async () => { calls.push('node'); },
      updateCanvasJob: async () => { calls.push('job'); },
      getUserCreditUsd: async () => 1,
      now: () => new Date(),
    },
  } as unknown as CanvasDispatchContext;
  return { ctx, calls };
}

it('dispatches each Lyria model as permanent audio without a video or Mentalok request', async () => {
  for (const id of ['google:lyria-4', 'google:lyria-3.5', 'google:lyria-3-clip-preview']) {
    const { ctx, calls } = context(id);
    const result = await googleProvider.dispatch(ctx);
    assert.ok(result.ok);
    assert.equal(result.job.outputKind, 'audio');
    assert.deepEqual(calls, ['google', 'persist', 'node', 'job']);
  }
});

it('stores Seed audio and settles measured seconds before completion', async () => {
  const { ctx, calls } = context('argolink:seed-audio-1.0');
  const result = await argolinkProvider.dispatch(ctx);
  assert.ok(result.ok);
  assert.equal(result.job.chargedUsd, 0.0396);
  assert.deepEqual(calls, ['argolink', 'persist', 'settle', 'node', 'job']);
});

it('rejects empty prompts and oversized Seed prompts before provider dispatch', () => {
  const { ctx } = context('argolink:seed-audio-1.0');
  assert.equal(argolinkProvider.validateInputs!(ctx.spec, ctx.node, { ...ctx.inputs, prompt: 'a'.repeat(3001) }).ok, false);
  assert.equal(googleProvider.validateInputs!(ctx.spec, ctx.node, { ...ctx.inputs, prompt: ' ' }).ok, false);
});

it('never settles or completes when permanent audio upload fails', async () => {
  const { ctx, calls } = context('argolink:seed-audio-1.0');
  ctx.resolved.persistAudio = async () => { throw new Error('upload failed'); };
  await assert.rejects(argolinkProvider.dispatch(ctx), /upload failed/);
  assert.deepEqual(calls, ['argolink']);
});
