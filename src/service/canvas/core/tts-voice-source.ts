export const TTS_VOICE_SOURCES = ['default', 'character', 'clone'] as const;
export type TtsVoiceSource = (typeof TTS_VOICE_SOURCES)[number];

// Saved nodes without voiceSource keep the old rule: character wins, then clone, else preset.
export function ttsVoiceSource(params?: Record<string, unknown>): TtsVoiceSource {
  const raw = params?.voiceSource;
  if (raw === 'default' || raw === 'character' || raw === 'clone') return raw;
  if (typeof params?.characterId === 'string' && params.characterId.trim()) return 'character';
  if (typeof params?.ttsVoiceId === 'string' && params.ttsVoiceId.trim()) return 'clone';
  return 'default';
}

export function ttsVoiceSourceIssue(params?: Record<string, unknown>) {
  const source = ttsVoiceSource(params);
  if (source === 'character' && !(typeof params?.characterId === 'string' && params.characterId.trim())) {
    return '請選擇角色聲音';
  }
  if (source === 'clone' && !(typeof params?.ttsVoiceId === 'string' && params.ttsVoiceId.trim())) {
    return '請先上傳要複製的聲音';
  }
}
