'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { uploadCanvasMediaFile } from './workspace/upload-canvas-media';

export function QuickRunSlot({ node, onChange, setUploading, isZh }: {
  node: CanvasNode; isZh: boolean;
  onChange: (id: string, patch: Partial<CanvasNodeData>) => void;
  setUploading: (busy: boolean) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const { mediaKind: kind = 'image', mediaUrl, label, fileName } = node.data;
  async function upload(file: File) {
    if (!file.type.startsWith(`${kind}/`)) return toast.error(isZh ? '檔案類型不符' : 'Unexpected file type');
    setUploading(true);
    setProgress(0);
    try {
      const result = await uploadCanvasMediaFile(file, setProgress);
      if (!result.ok) return toast.error(result.error);
      if (result.mediaKind !== kind) return toast.error(isZh ? '檔案類型不符' : 'Unexpected file type');
      // Replace the file in place, preserving every reference and its order.
      onChange(node.id, { mediaUrl: result.url, mediaKind: kind, fileName: result.fileName, outputMeta: undefined });
    } catch { toast.error('上傳失敗，請再試一次。'); }
    finally { setProgress(null); setUploading(false); }
  }
  return <label className="flex cursor-pointer items-center gap-4 rounded-xl border border-dashed border-white/20 p-3 hover:border-[#c6f24b] focus-within:ring-2 focus-within:ring-[#c6f24b]">
    {mediaUrl && kind === 'image' ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={mediaUrl} alt="" className="size-20 rounded-lg object-contain" />
    ) : <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-white/5 text-2xl text-[#c6f24b]">+</span>}
    <span className="min-w-0 text-sm">{label?.replace(/^上傳\s*\d+｜/, '') || '上傳素材'}
      <span className="mt-1 block truncate text-xs text-white/60">{progress !== null ? `${isZh ? '上傳中' : 'Uploading'} ${progress}%` : mediaUrl ? `${isZh ? '更換' : 'Replace'} · ${fileName ?? kind}` : isZh ? '選擇檔案' : 'Choose file'}</span>
    </span>
    <input className="sr-only" type="file" accept={`${kind}/*`} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file);
    }} />
  </label>;
}
