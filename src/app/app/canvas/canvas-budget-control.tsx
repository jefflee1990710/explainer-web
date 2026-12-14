'use client';

import { Wallet, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { CanvasBudget } from '@/model/canvas-budget';
import { readCanvasBudgetAction, saveCanvasBudgetAction } from '@/presentation/actions/canvas-budget';

const fields = [
  ['projectUsd','專案累計','Project lifetime'],
  ['flowUsd','每次流程','Per flow run'],
  ['nodeUsd','節點每次執行','Per node execution'],
] as const;

// Load on demand so opening a canvas never requires a separate budget request.
export function CanvasBudgetControl({canvasId,isZh}:{canvasId:string;isZh:boolean}) {
  const t = (zh:string,en:string) => isZh ? zh : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const [data,setData] = useState<Awaited<ReturnType<typeof readCanvasBudgetAction>>>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const title = t('執行預算','Execution budget');
  async function open() {
    setData(undefined);
    setError('');
    setBusy(true);
    dialog.current?.showModal();
    try { setData(await readCanvasBudgetAction(canvasId)); }
    catch { setError(t('無法讀取預算，請重新開啟。','Could not load limits. Reopen to retry.')); }
    finally { setBusy(false); }
  }
  async function save(form:HTMLFormElement) {
    const values = new FormData(form);
    const limits:CanvasBudget = {};
    for (const [key] of fields) {
      const value = values.get(key);
      if (value) limits[key] = Number(value);
    }
    setBusy(true);
    setError('');
    try { await saveCanvasBudgetAction(canvasId,limits); dialog.current?.close(); }
    catch { setError(t('儲存失敗，請檢查金額與權限。','Could not save. Check amounts and permissions.')); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" aria-haspopup="dialog" title={title} aria-label={title} disabled={busy} onClick={open}
      className="grid size-9 cursor-pointer place-items-center rounded-lg border border-transparent text-white/65 hover:border-white/30 hover:bg-white/15 hover:text-white focus-visible:outline-[#c6f24b]"><Wallet size={18}/></button>
    <dialog ref={dialog} aria-label={title} className="m-auto w-[min(92vw,23rem)] rounded-xl border border-white/15 bg-[#12161f] p-5 text-sm text-white backdrop:bg-black/60">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{title} (USD)</h2>
        <button type="button" aria-label={t('關閉','Close')} onClick={()=>dialog.current?.close()} className="rounded-lg p-2 hover:bg-white/10"><X size={16}/></button>
      </div>
      {!data && busy && <p>{t('載入中…','Loading…')}</p>}
      {data && <form className="space-y-3" onSubmit={event=>{event.preventDefault();void save(event.currentTarget);}}>
        <p className="text-xs leading-5 text-white/70">{t('留空代表不限。專案累計包含所有成員過往未退款的任務。設定任何上限後，無法執行按 token 計費等沒有固定上限的任務。','Leave blank for no limit. Project spend includes all members’ past unrefunded jobs. Any limit blocks uncapped jobs, including token billing.')}</p>
        {fields.map(([key,zh,en])=><label key={key} className="flex items-center justify-between gap-3">{t(zh,en)}
          <input name={key} type="number" min="0" step="0.0001" placeholder={t('不限','Unlimited')} defaultValue={data.limits[key]} disabled={!data.canEdit || busy} className="w-32 rounded-lg border border-white/15 bg-[#10141c] px-2 py-1.5 focus-visible:outline-[#c6f24b]"/>
        </label>)}
        {data.canEdit ? <button type="submit" disabled={busy} className="w-full rounded-lg bg-[#c6f24b] py-2 font-semibold text-black hover:bg-[#d4fa77] disabled:opacity-50">{t('儲存預算','Save budget')}</button>
          : <p className="text-xs text-white/70">{t('只有擁有者可以變更預算。','Only the owner can change limits.')}</p>}
      </form>}
      {error && <p role="alert" className="mt-2 text-red-300">{error}</p>}
    </dialog>
  </>;
}
