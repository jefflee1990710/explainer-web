import { DialogBackdrop } from '@/presentation/components/dialog-backdrop';

// Two separate confirms sit above the version preview.
export function CanvasHistoryApplyConfirm({ step, version, isZh, busy, onBack, onContinue, onConfirm }: {
  step: 1 | 2;
  version: number;
  isZh: boolean;
  busy: boolean;
  onBack: () => void;
  onContinue: () => void;
  onConfirm: () => void;
}) {
  const title = step === 1
    ? (isZh ? '套用此版本？' : 'Apply this version?')
    : (isZh ? '再次確認' : 'Confirm again');
  const body = step === 1
    ? (isZh
      ? `目前畫布會改成 V${version} 的內容。較新的畫布內容會被取代，並另存成一筆新的最新版本。先前的版本紀錄仍會保留。`
      : `The current canvas will match V${version}. Newer canvas content will be replaced, and this apply is saved as a new latest version. Older version records stay in the list.`)
    : (isZh ? `再次確認要把目前畫布更新成 V${version}？` : `Confirm again: update the current canvas to V${version}?`);
  return <DialogBackdrop className="grid place-items-center bg-black/75 p-4" zIndex={step === 1 ? 100 : 110} onClick={onBack}>
    <div role="alertdialog" aria-modal="true" aria-labelledby="history-apply-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-white/15 bg-[#10141c] p-5 text-white shadow-2xl">
      <h3 id="history-apply-title" className="text-base font-semibold">{title}</h3>
      <p className="mt-3 text-sm leading-6 text-white/75">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/10 disabled:opacity-40" disabled={busy} onClick={onBack}>{isZh ? '返回' : 'Back'}</button>
        {step === 1
          ? <button type="button" aria-label={isZh ? '繼續' : 'Continue'} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 text-sm font-bold text-black disabled:opacity-40" disabled={busy} onClick={onContinue}>{isZh ? '繼續' : 'Continue'}</button>
          : <button type="button" aria-label={isZh ? '確認套用' : 'Confirm apply'} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 text-sm font-bold text-black disabled:opacity-40" disabled={busy} onClick={onConfirm}>{isZh ? '確認套用' : 'Confirm apply'}</button>}
      </div>
    </div>
  </DialogBackdrop>;
}
