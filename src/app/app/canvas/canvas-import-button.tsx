'use client';

import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import { importScdlAction } from '@/presentation/actions/canvas-scdl';

export function CanvasImportButton({ isZh, folderId, onOpen }: {
  isZh: boolean;
  folderId?: string;
  onOpen: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function importFile(file: File) {
    if (!/\.scdl$/i.test(file.name) || file.size > 4_000_000) {
      toast.error(isZh ? '請選擇 4 MB 以內的 .scdl 檔案' : 'Choose a .scdl file up to 4 MB');
      return;
    }
    setBusy(true);
    try {
      const id = await importScdlAction(file, folderId);
      if (!id) throw new Error('Invalid file');
      onOpen(id);
    } catch {
      toast.error(isZh ? '匯入失敗，請檢查檔案、加密來源和素材權限。' : 'Import failed. Check the file, its encryption source and asset permissions.');
    } finally { setBusy(false); }
  }
  return <>
    <input ref={input} hidden type="file" accept=".scdl" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void importFile(file);
    }} />
    <button type="button" disabled={busy} onClick={() => input.current?.click()}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-semibold hover:bg-white/10 disabled:opacity-50">
      <Upload className="size-3.5" />
      {busy ? (isZh ? '匯入中…' : 'Importing…') : (isZh ? '匯入 SCDL' : 'Import SCDL')}
    </button>
  </>;
}
