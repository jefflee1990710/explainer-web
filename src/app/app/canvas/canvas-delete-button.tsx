'use client';

import { Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';

export function CanvasDeleteButton({ title, isZh, onConfirm, showLabel }: {
  showLabel?: boolean;
  title: string;
  isZh: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const label = isZh ? '刪除畫布' : 'Delete canvas';
  return <>
    <button type="button" title={label} aria-label={label} aria-haspopup="dialog" disabled={busy}
      onClick={() => dialog.current?.showModal()}
      className={showLabel ? 'flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-rose-300 hover:bg-rose-400/10' : 'ml-auto grid h-6 w-6 cursor-pointer place-items-center rounded-md text-white/40 hover:bg-white/10 hover:text-rose-300'}>
      <Trash2 className={showLabel ? 'size-4' : 'size-3'} aria-hidden />
      {showLabel && label}
    </button>
    <dialog ref={dialog} aria-label={label} onKeyDown={event => event.stopPropagation()}
      onCancel={event => { if (busy) event.preventDefault(); }}
      className="m-auto w-[min(92vw,400px)] rounded-2xl border border-white/15 bg-[#10141c] p-5 text-left text-sm text-white shadow-2xl backdrop:bg-black/70">
      <h2 className="text-base font-bold">{isZh ? '刪除畫布？' : 'Delete canvas?'}</h2>
      <p className="my-4 whitespace-normal break-words text-white/70">{isZh ? `將永久刪除「${title}」，此操作無法復原。` : `“${title}” will be permanently deleted. This cannot be undone.`}</p>
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} className="rounded-lg px-3 py-2 hover:bg-white/10" onClick={() => dialog.current?.close()}>{isZh ? '取消' : 'Cancel'}</button>
        <button type="button" disabled={busy} className="rounded-lg bg-rose-600 px-3 py-2 font-semibold hover:bg-rose-500 disabled:opacity-50" onClick={async () => {
          setBusy(true);
          try { await onConfirm(); } finally { dialog.current?.close(); setBusy(false); }
        }}>{busy ? (isZh ? '刪除中…' : 'Deleting…') : label}</button>
      </div>
    </dialog>
  </>;
}
