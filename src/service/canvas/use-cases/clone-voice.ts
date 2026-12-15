import { canvasVoicesCollection } from '@/dao/canvas-voices';
import { isVoiceSampleLanguage, VOICE_SAMPLE_MAX_BYTES, VOICE_SAMPLE_MIN_SECONDS, VOICE_SAMPLE_MAX_SECONDS, isVoiceSampleMime } from '@/model/character-voice-sample';
import { createVoiceClone, deleteVoiceClone } from '@/service/voice/elevenlabs';
import { probeAudioSeconds } from '@/service/voice/voice-swap';

type CloneVoiceDeps = {
  probe: typeof probeAudioSeconds;
  clone: typeof createVoiceClone;
  remove: typeof deleteVoiceClone;
  save: (voice: import('@/dao/canvas-voices').CanvasVoice) => Promise<void>;
};

// Validate uploaded bytes before allocating an ElevenLabs voice slot.
export async function cloneCanvasVoice(clerkUserId: string, form: FormData, deps: Partial<CloneVoiceDeps> = {}) {
  const resolved: CloneVoiceDeps = {
    probe: probeAudioSeconds, clone: createVoiceClone, remove: deleteVoiceClone,
    save: async voice => { await (await canvasVoicesCollection()).insertOne(voice); },
    ...deps,
  };
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new Error('請選擇聲音檔');
  if (!isVoiceSampleMime(file.type)) throw new Error('不支援此聲音格式');
  if (file.size > VOICE_SAMPLE_MAX_BYTES) throw new Error('聲音檔不可超過 10MB');
  const extension = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
  const seconds = await resolved.probe(Buffer.from(await file.arrayBuffer()), extension);
  if (seconds === null || seconds < VOICE_SAMPLE_MIN_SECONDS || seconds > VOICE_SAMPLE_MAX_SECONDS) {
    throw new Error(`示範聲音需為 ${VOICE_SAMPLE_MIN_SECONDS}–${VOICE_SAMPLE_MAX_SECONDS} 秒`);
  }
  const language = form.get('language');
  const voiceId = await resolved.clone({
    name: file.name, file, filename: file.name,
    language: isVoiceSampleLanguage(language) ? language : 'yue',
  });
  try {
    await resolved.save({ clerkUserId, elevenVoiceId: voiceId, name: file.name, createdAt: new Date() });
  } catch (error) {
    await resolved.remove(voiceId);
    throw error;
  }
  return { voiceId, name: file.name };
}
