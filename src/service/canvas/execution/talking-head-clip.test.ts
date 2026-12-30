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
      analyzeBackgroundLighting: async (url) => {
        calls.push(`light:${url}`);
        return 'Key light from upper left, cool daylight, soft bounce under the chin.';
      },
      submitImage: async (input) => {
        calls.push(`image:${input.model}:${input.referenceImageUrls?.join(',')}`);
        assert.match(input.prompt, /medium shot/i);
        assert.match(input.prompt, /upper left/);
        assert.match(input.prompt, /natural skin/i);
        assert.match(input.prompt, /white fabric stays white/i);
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
      'light:https://blob.example/room.png',
      'image:gemini-3-pro-image:https://blob.example/face.png,https://blob.example/room.png',
      'tts:Hello there',
      'video:heygen/heygen-avatar-6:https://blob.example/still.png:https://blob.example/voice.mp3',
    ]);
    assert.equal(submitted.externalJobId, 'vid-1');
    assert.equal(submitted.statusUrl, 'https://openrouter.ai/api/v1/videos/vid-1');
  });

  it('submits Walk and Talk to HeyGen Avatar 6', async () => {
    let submitted: { model?: string; prompt?: string } = {};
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
      analyzeBackgroundLighting: async () => 'Key light from camera left, warm indoor practicals.',
      submitImage: async (input) => {
        assert.match(input.prompt, /full[- ]body/i);
        assert.match(input.prompt, /camera left/);
        return { request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] };
      },
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async () => Buffer.from('mp3'),
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      submitVideo: async (input) => {
        submitted = input;
        return { request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' };
      },
    });
    assert.equal(submitted.model, 'heygen/heygen-avatar-6');
    assert.match(submitted.prompt ?? '', /Walk slowly/);
  });

  it('falls back to a generic lighting note when analysis fails', async () => {
    await submitTalkingHeadClip({
      clerkUserId: 'user-1', jobIdHex: 'job1', canvasIdHex: 'canvas1',
      node: node({ prompt: 'Hello there', toolParams: { language: 'en', voicePreset: 'bella' } }),
      inputs: {
        refImages: [], videos: [], startImage: 'https://blob.example/face.png',
        image: 'https://blob.example/room.png', prompt: 'Hello there',
      },
    }, {
      analyzeBackgroundLighting: async () => { throw new Error('lighting down'); },
      submitImage: async (input) => {
        assert.match(input.prompt, /natural skin/i);
        assert.match(input.prompt, /white fabric stays white/i);
        assert.doesNotMatch(input.prompt, /Match Image 2 lighting exactly/);
        return { request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] };
      },
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async () => Buffer.from('mp3'),
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      submitVideo: async () => ({ request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' }),
    });
  });

  it('skips lighting analysis when no background image is wired', async () => {
    let analyzed = false;
    await submitTalkingHeadClip({
      clerkUserId: 'user-1', jobIdHex: 'job1', canvasIdHex: 'canvas1',
      node: node({ prompt: 'Hello there', toolParams: { language: 'en', voicePreset: 'bella' } }),
      inputs: { refImages: [], videos: [], startImage: 'https://blob.example/face.png', prompt: 'Hello there' },
    }, {
      analyzeBackgroundLighting: async () => {
        analyzed = true;
        return 'should not run';
      },
      submitImage: async (input) => {
        assert.doesNotMatch(input.prompt, /should not run/);
        return { request_id: 'img', status: 'completed', images: [{ url: 'https://cdn.example/still.png' }] };
      },
      persistImageUrl: async () => 'https://blob.example/still.png',
      synthesizeSpeech: async () => Buffer.from('mp3'),
      persistAudioBuffer: async () => 'https://blob.example/voice.mp3',
      submitVideo: async () => ({ request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' }),
    });
    assert.equal(analyzed, false);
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
      analyzeBackgroundLighting: async () => assert.fail('no background means no lighting analysis'),
      canvasResourceOwner: async () => assert.fail('default source must not authorize a saved clone'),
      ownsCanvasResource: async () => assert.fail('default source must not authorize a saved clone'),
      submitVideo: async () => ({ request_id: 'vid-1', status_url: 'https://openrouter.ai/api/v1/videos/vid-1', status: 'queued' }),
    });
    assert.notEqual(spokenVoice, 'private-raw-voice');
    assert.ok(spokenVoice);
  });
});
