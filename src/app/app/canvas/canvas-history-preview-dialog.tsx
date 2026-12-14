'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { DialogBackdrop } from '@/presentation/components/dialog-backdrop';
import { previewCanvasRevisionAction } from '@/presentation/actions/canvas-history';
import type { CanvasRevisionFailure, CanvasRevisionSummary, CanvasRevisionView } from '@/model/canvas-history';
import { historySourceLabel } from './canvas-history-labels';
import { CanvasHistoryPreviewCanvas } from './canvas-history-preview-canvas';
import { CanvasHistoryApplyConfirm } from './canvas-history-apply-confirm';

type Load = { ok: true; view: CanvasRevisionView } | { ok: false; reason: CanvasRevisionFailure };
function historyRevisionError(reason: CanvasRevisionFailure, isZh: boolean): string {
  if (reason === 'truncated' || reason === 'gap' || reason === 'invalid') return isZh ? '此版本的紀錄不完整，無法顯示或套用畫布。' : 'This version record is incomplete, so its canvas cannot be shown or applied.';
  if (reason === 'running') return isZh ? '畫布正在生成，請完成後再套用。' : 'Wait until generation finishes before applying a version.';
  if (reason === 'conflict') return isZh ? '畫布剛被更新，請關閉後重新整理再試。' : 'The canvas just changed. Close this view and refresh.';
  if (reason === 'forbidden') return isZh ? '此版本包含尚未授權的私人資源，無法套用。' : 'This version uses a private resource you cannot apply.';
  if (reason === 'current') return isZh ? '這已是目前版本。' : 'This is already the current version.';
  return isZh ? '無法載入這個版本。' : 'Could not load this version.';
}

export function CanvasHistoryPreviewDialog({ canvasId, revision, isZh, onClose, onRestore }: {
  canvasId: string;
  revision: CanvasRevisionSummary;
  isZh: boolean;
  onClose: () => void;
  onRestore: (version: number) => Promise<{ ok: true } | { ok: false; reason: CanvasRevisionFailure }>;
}) {
  const [loaded, setLoaded] = useState<Load | null>(null);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    void previewCanvasRevisionAction(canvasId, revision.version).then((result) => {
      if (alive) setLoaded(result);
    }).catch(() => {
      if (alive) setLoaded({ ok: false, reason: 'not_found' });
    });
    return () => { alive = false; };
  }, [canvasId, revision.version]);
  useEffect(() => { panel.current?.focus(); }, [loaded]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || applying) return;
      event.preventDefault();
      event.stopPropagation();
      if (step > 0) setStep(step === 2 ? 1 : 0);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, step, applying]);
  async function apply() {
    setApplying(true);
    setApplyError('');
    try {
      const result = await onRestore(revision.version);
      if (result.ok) onClose();
      else { setApplyError(historyRevisionError(result.reason, isZh)); setStep(0); }
    } catch {
      setApplyError(isZh ? '連線失敗，請重試。' : 'Connection failed. Please retry.');
      setStep(0);
    } finally {
      setApplying(false);
    }
  }
  const view = loaded?.ok ? loaded.view : null;
  const currentLabel = isZh ? '這已是目前版本。' : 'This is already the current version.';
  return <>
    <DialogBackdrop className="grid place-items-center bg-black/70 p-3 backdrop-blur-sm" zIndex={80} onClick={() => { if (!applying && step === 0) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="history-preview-title" aria-busy={loaded === null} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()} className="flex h-[min(48rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#10141c] text-white shadow-2xl outline-none">
        <header className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div>
            <h2 id="history-preview-title" className="text-base font-semibold">{isZh ? `版本 V${revision.version}` : `Version V${revision.version}`}{view?.current ? <span className="ml-2 text-xs font-bold text-[#c6f24b]">{isZh ? '目前版本' : 'Current'}</span> : null}</h2>
            <p className="mt-1 text-xs text-white/55">{historySourceLabel(revision.source, isZh)} · {new Date(revision.createdAt).toLocaleString(isZh ? 'zh-HK' : 'en-US')}{view ? ` · ${view.title}` : ''}</p>
          </div>
          <button type="button" aria-label={isZh ? '關閉版本預覽' : 'Close version preview'} className="rounded-lg border border-white/15 p-1.5 text-white/70 hover:bg-white/10" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="min-h-0 flex-1 p-3">
          {loaded === null && <p role="status" className="grid h-full place-items-center text-sm text-white/60"><Loader2 className="mx-auto mb-2 animate-spin" aria-hidden="true" />{isZh ? '載入畫布…' : 'Loading canvas…'}</p>}
          {loaded && !loaded.ok && <p role="alert" className="grid h-full place-items-center px-6 text-center text-sm text-white/75">{historyRevisionError(loaded.reason, isZh)}</p>}
          {view && <CanvasHistoryPreviewCanvas key={view.version} view={view} locale={isZh ? 'zh-Hant' : 'en'} emptyLabel={isZh ? '此版本沒有節點' : 'This version has no nodes'} />}
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3">
          {applyError ? <p role="alert" className="text-xs text-rose-300">{applyError}</p> : <p className="text-xs text-white/45">{isZh ? '只顯示這個版本的畫布。' : 'This view shows that version’s canvas only.'}</p>}
          {view && <button type="button" aria-label={isZh ? '套用此版本' : 'Apply version'} title={view.current ? currentLabel : undefined} disabled={view.current || applying || step > 0} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 text-sm font-bold text-black disabled:opacity-40" onClick={() => setStep(1)}>{isZh ? '套用' : 'Apply'}</button>}
        </footer>
      </div>
    </DialogBackdrop>
    {step !== 0 && <CanvasHistoryApplyConfirm step={step} version={revision.version} isZh={isZh} busy={applying} onBack={() => setStep(step === 2 ? 1 : 0)} onContinue={() => setStep(2)} onConfirm={() => { void apply(); }} />}
  </>;
}
