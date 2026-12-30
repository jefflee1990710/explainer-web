import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { validateScroToolInputs } from '@/service/canvas/execution/scro-dispatch';
import { submitTalkingHeadClip } from './talking-head-clip';
import { TALKING_HEAD_CLIP_MODEL_ID } from '@/service/canvas/core/talking-head-clip';

function node(extra?: Partial<CanvasNode['data']>): CanvasNode {
  return { id: 'th', type: 'model', position: { x: 0, y: 0 }, data: { modelId: TALKING_HEAD_CLIP_MODEL_ID, ...extra } };
}

describe('Talking Head clip dispatch', () => {
  it('requires a character image and transcript', () => {
    const missingImage = validateScroToolInputs(TALKING_HEAD_CLIP_MODEL_ID, node({ prompt: 'Hello' }), {
      refImages: [], videos: [], prompt: 'Hello',
    });
    assert.equal(missingImage.ok, false);
    const missingScript = validateScroToolInputs(TALKING_HEAD_CLIP_MODEL_ID, node(), {
      refImages: [], videos: [], startImage: 'https://blob.example/face.png',
    });
    assert.equal(missingScript.ok, false);
    const ok = validateScroToolInputs(TALKING_HEAD_CLIP_MODEL_ID, node({ prompt: 'Hello' }), {
      refImages: [], videos: [], startImage: 'https://blob.example/face.png', prompt: 'Hello',
    });
    assert.deepEqual(ok, { ok: true });
  });

  it('creates a first frame, TTS audio, then submits Avatar 6', async () => {
    const calls: string[] = [];
    const submitted = await submitTalkingHeadClip({
      clerkUserId: 'user-1',
      jobIdHex: 'job1',
      canvasIdHex: 'canvas1',
      node: node({
        prompt: 'Hello there',
        aspectRatio: '9:16',
        resolution: '1k',
        toolParams: { avatarTemplate: 'still', language: 'en', voicePreset: 'bella' },
      }),
      inputs: {
        refImages: [],
        videos: [],
        startImage: 'https://blob.example/face.png',
        image: 'https://blob.example/room.png',
        prompt: 'Hello there',
      },
    }, {
      submitImage: async (input) => {
        calls.push(`image:${input.model}:${input.referenceImageUrls?.join(',')}`);
        assert.match(input.prompt, /medium shot/i);
        return { request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] };
      },
      persistImageUrl: async (url) => `https://blob.example/${url.split('/').pop()}`,
      synthesizeSpeech: async (_voice, text) => {
        calls.push(`tts:${text}`);
        return Buffer.from('mp3');
      },
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      submitVideo: async (input) => {
        calls.push(`video:${input.model}:${input.startImageUrl}:${input.audioUrl}`);
        assert.match(input.prompt ?? '', /Stay in place/);
        return { request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' };
      },
    });
    assert.deepEqual(calls, [
      'image:gemini-3-pro-image:https://blob.example/face.png,https://blob.example/room.png',
      'tts:Hello there',
      'video:heygen/heygen-avatar-6:https://blob.example/still.png:https://blob.example/voice.mp3',
    ]);
    assert.equal(submitted.externalJobId, 'vid-1');
    assert.equal(submitted.statusUrl, 'https://openrouter.ai/api/v1/videos/vid-1');
  });

  it('submits Walk and Talk to HeyGen Video 1 with audio-matched duration', async () => {
    let submitted: { model?: string; durationSeconds?: number; resolution?: string; prompt?: string } = {};
    await submitTalkingHeadClip({
      clerkUserId: 'user-1', jobIdHex: 'job1', canvasIdHex: 'canvas1',
      node: node({
        prompt: 'Hello there', aspectRatio: '9:16', resolution: '1k',
        toolParams: { avatarTemplate: 'walk', language: 'en', voicePreset: 'bella' },
      }),
      inputs: {
        refImages: [], videos: [], startImage: 'https://blob.example/face.png',
        image: 'https://blob.example/room.png', prompt: 'Hello there',
      },
    }, {
      submitImage: async (input) => {
        assert.match(input.prompt, /full[- ]body/i);
        return { request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] };
      },
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async () => Buffer.from('mp3'),
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      probeAudioDurationSec: async () => 24.2,
      submitVideo: async (input) => {
        submitted = input;
        return { request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' };
      },
    });
    assert.equal(submitted.model, 'heygen/heygen-video-1');
    assert.equal(submitted.durationSeconds, 25);
    assert.equal(submitted.resolution, '1080p');
    assert.match(submitted.prompt ?? '', /Walk slowly/);
    assert.match(submitted.prompt ?? '', /reference audio/i);
  });

  it('rejects Walk and Talk when speech is longer than 30 seconds', async () => {
    await assert.rejects(() => submitTalkingHeadClip({
      clerkUserId: 'user-1', jobIdHex: 'job1', canvasIdHex: 'canvas1',
      node: node({
        prompt: 'Hello there',
        toolParams: { avatarTemplate: 'walk', language: 'en', voicePreset: 'bella' },
      }),
      inputs: { refImages: [], videos: [], startImage: 'https://blob.example/face.png', prompt: 'Hello there' },
    }, {
      submitImage: async () => ({ request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] }),
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async () => Buffer.from('mp3'),
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      probeAudioDurationSec: async () => 31.2,
      submitVideo: async () => assert.fail('walk over 30s must not submit video'),
    }), /Walk & Talk 講稿最長 30 秒/);
  });

  it('uses the default preset when voiceSource is default, even if a clone is saved', async () => {
    let spokenVoice = '';
    await submitTalkingHeadClip({
      clerkUserId: 'user-1', jobIdHex: 'job1', canvasIdHex: 'canvas1',
      node: node({
        prompt: 'Hello there',
        toolParams: { voiceSource: 'default', ttsVoiceId: 'private-raw-voice', voicePreset: 'bella', language: 'en' },
      }),
      inputs: { refImages: [], videos: [], startImage: 'https://blob.example/face.png', prompt: 'Hello there' },
    }, {
      submitImage: async () => ({ request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] }),
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async (voice) => { spokenVoice = voice; return Buffer.from('mp3'); },
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      canvasResourceOwner: async () => assert.fail('default source must not authorize a saved clone'),
      ownsCanvasResource: async () => assert.fail('default source must not authorize a saved clone'),
      submitVideo: async () => ({ request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' }),
    });
    assert.notEqual(spokenVoice, 'private-raw-voice');
    assert.ok(spokenVoice);
  });
});
