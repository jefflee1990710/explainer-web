import assert from 'node:assert/strict';
import { it } from 'node:test';
import { cloneCanvasVoice } from './clone-voice';

function sample() {
  const form = new FormData();
  form.set('file', new File(['audio'], 'my-voice.wav', { type: 'audio/wav' }));
  form.set('language', 'en');
  return form;
}

it('clones a validated upload and records ownership', async () => {
  const result = await cloneCanvasVoice('owner', sample(), {
    probe: async () => 10,
    clone: async input => { assert.equal(input.language, 'en'); assert.equal(input.filename, 'my-voice.wav'); return 'cloned-voice-id'; },
    save: async voice => { assert.equal(voice.clerkUserId, 'owner'); assert.equal(voice.elevenVoiceId, 'cloned-voice-id'); },
  });
  assert.deepEqual(result, { voiceId: 'cloned-voice-id', name: 'my-voice.wav' });
});

it('rejects unreadable or out-of-range audio before cloning', async () => {
  for (const seconds of [null, 0, 4, 301]) {
    await assert.rejects(cloneCanvasVoice('owner', sample(), {
      probe: async () => seconds,
      clone: async () => assert.fail('invalid audio must not allocate a voice'),
    }), /5–300/);
  }
});

it('deletes the allocated clone if ownership persistence fails', async () => {
  let removed = '';
  await assert.rejects(cloneCanvasVoice('owner', sample(), {
    probe: async () => 10,
    clone: async () => 'orphan-voice',
    save: async () => { throw new Error('save failed'); },
    remove: async id => { removed = id; },
  }), /save failed/);
  assert.equal(removed, 'orphan-voice');
});
