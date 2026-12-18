'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { CanvasMediaKind } from '@/model/canvas';
import { useCanvasNodeActions } from './port-colors';
import { uploadCanvasMediaFile } from '../workspace/upload-canvas-media';

// Fill the existing slot so connections and timeline references stay intact.
export function EmptyMediaInput({ id, kind }: { id: string; kind: CanvasMediaKind }) {
  const { readOnly, locale, onUpdateNodeData } = useCanvasNodeActions();
  const [busy, setBusy] = useState(false);
  const isZh = locale.startsWith('zh');
  const style = `grid ${kind === 'audio' ? 'h-[54px]' : 'h-[180px]'} place-items-center rounded-[10px] border border-dashed border-white/15 text-xs`;
  if (readOnly) return <div className={`${style} text-white/45`}>{isZh ? '無媒體' : 'No media'}</div>;
  async function upload(file: File) {
    const mismatch = isZh ? '檔案類型不符' : 'Wrong file type';
    if (!file.type.startsWith(`${kind}/`)) { toast.error(mismatch); return; }
    setBusy(true);
    try {
      const result = await uploadCanvasMediaFile(file);
      if (!result.ok) { toast.error(result.error); return; }
      if (result.mediaKind !== kind) { toast.error(mismatch); return; }
      onUpdateNodeData(id, { mediaUrl: result.url, fileName: result.fileName, mediaKind: kind });
    } catch { toast.error(isZh ? '上傳失敗' : 'Upload failed'); }
    finally { setBusy(false); }
  }
  return <label className={`${style} nodrag cursor-pointer text-white/70 hover:border-[#c6f24b] focus-within:ring-2 focus-within:ring-[#c6f24b]`}>
    {busy ? (isZh ? '上傳中…' : 'Uploading…') : (isZh ? '上傳媒體' : `Upload ${kind}`)}
    <input className="sr-only" type="file" accept={`${kind}/*`} disabled={busy} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file);
    }} />
  </label>;
}
