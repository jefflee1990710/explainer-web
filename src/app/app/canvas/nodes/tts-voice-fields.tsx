'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { cloneCanvasVoiceAction } from '@/presentation/actions/canvas-voice';
import { VOICE_SAMPLE_MAX_BYTES, VOICE_SAMPLE_MIME_TYPES } from '@/model/character-voice-sample';

// Character selection takes precedence; the uploaded clone remains available after deselection.
export function TtsVoiceFields({ toolParams, isZh, disabled, onChange }: {
  toolParams: Record<string, unknown>;
  isZh: boolean;
  disabled: boolean;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const latestChange = useRef(onChange);
  useLayoutEffect(() => { latestChange.current = onChange; }, [onChange]);
  const character = Boolean(toolParams.characterId);
  const voice = typeof toolParams.ttsVoiceId === 'string' && !!toolParams.ttsVoiceId;
  async function upload(file?: File) {
    if (!file || lock.current) return;
    if (file.size > VOICE_SAMPLE_MAX_BYTES) { setError(isZh ? '聲音檔不可超過 10MB' : 'Audio must be under 10 MB.'); return; }
    lock.current = true;
    setUploading(true);
    setError('');
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('language', String(toolParams.language ?? 'yue'));
      const result = await cloneCanvasVoiceAction(form);
      if (!result.ok) { setError(result.error); return; }
      latestChange.current({ ttsVoiceId: result.voiceId, ttsVoiceName: result.name });
    } catch { setError(isZh ? '上傳失敗，請重試。' : 'Upload failed. Please retry.'); }
    finally { lock.current = false; setUploading(false); }
  }
  return <div className="nodrag nowheel flex flex-col gap-1.5">
    <span className="text-[10px] text-white/50">{isZh ? '聲音' : 'Voice'}</span>
    {character ? <p className="rounded-lg border border-white/10 bg-white/5 p-2 text-[11px] text-white/75">{isZh ? '使用所選角色的預設聲音' : "Use the selected character’s default voice"}</p> : <>
      {voice ? <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/80">
        <span className="min-w-0 flex-1 truncate">{String(toolParams.ttsVoiceName || (isZh ? '自訂聲音' : 'Custom voice'))}</span>
        <button type="button" disabled={disabled || uploading} aria-label={isZh ? '移除自訂聲音' : 'Remove custom voice'} onClick={() => onChange({ ttsVoiceId: undefined, ttsVoiceName: undefined })}><X className="size-3" /></button>
      </div> : <select aria-label={isZh ? '預設聲線' : 'Voice preset'} value={String(toolParams.voicePreset ?? 'cathy')} disabled={disabled || uploading}
        onChange={event => onChange({ voicePreset: event.target.value })}
        className="cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90">
        <option value="cathy">Cathy (粵語女)</option><option value="alan">Alan (粵語男)</option>
        <option value="una">Una (國語女)</option><option value="yu">Yu (國語男)</option>
        <option value="bella">Bella (EN Female)</option><option value="brian">Brian (EN Male)</option>
      </select>}
      <label className={`flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] text-white/80 ${disabled || uploading ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:bg-white/5'}`}>
        <Upload className="size-3" />{uploading ? (isZh ? '正在複製聲音…' : 'Cloning voice…') : (isZh ? '上傳聲音以複製' : 'Upload voice to clone')}
        <input type="file" className="hidden" accept={VOICE_SAMPLE_MIME_TYPES.join(',')} disabled={disabled || uploading}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void upload(file); }} />
      </label>
      <p className="text-[10px] text-white/40">{isZh ? '上傳自己的聲音，5–300 秒，最大 10MB。' : 'Upload your own voice, 5–300 seconds, up to 10 MB.'}</p>
    </>}
    {error && <p role="alert" className="text-[10px] text-rose-300">{error}</p>}
  </div>;
}
