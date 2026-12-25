'use client';

import { useState } from 'react';
import { GalleryHorizontalEnd, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { plazaEditorAction, publishPlazaAction, unpublishPlazaAction } from '@/presentation/actions/canvas-plaza';
import { suggestPlazaAction } from '@/presentation/actions/canvas-plaza-ai';
import { CanvasPlazaMedia } from './canvas-plaza-media';

type Editor = Awaited<ReturnType<typeof plazaEditorAction>>;
const empty = { title: '', description: '', coverId: '', resultId: '' };
const button = 'rounded-lg border border-white/15 px-3 py-1.5 hover:bg-white/10 disabled:opacity-50';
const input = 'mt-1 block w-full rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-sm';

export function CanvasPlazaPanel({ canvasId, isZh, saveBeforePlaza }: {
  canvasId: string;
  isZh: boolean;
  saveBeforePlaza: () => Promise<void>;
}) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [draft, setDraft] = useState(empty);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<'load' | 'suggest' | 'publish' | 'remove' | null>(null);
  const [error, setError] = useState('');
  const [needsReview, setNeedsReview] = useState(false);
  const images = editor?.choices.filter(item => item.kind === 'image') ?? [];
  const ready = confirmed && draft.title.trim() && draft.description.trim() &&
    images.some(item => item.id === draft.coverId) && editor?.choices.some(item => item.id === draft.resultId);

  async function load() {
    setBusy('load');
    setError('');
    setConfirmed(false);
    try {
      // Read choices only after queued edits have reached the server.
      await saveBeforePlaza();
      const next = await plazaEditorAction(canvasId);
      setEditor(next);
      setDraft(next.draft ?? { ...empty, resultId: next.suggestedResultId });
      setNeedsReview(false);
    } catch {
      setError(t('無法儲存畫布或載入發佈設定，請重試。', 'Could not save the canvas or load publishing settings. Please retry.'));
    } finally { setBusy(null); }
  }

  async function suggest() {
    setBusy('suggest');
    setError('');
    try {
      const { title, description } = await suggestPlazaAction(canvasId, isZh);
      setDraft({ ...draft, title, description });
    } catch {
      setError(t('AI 填寫失敗，已保留原文。請重試或手動填寫。', 'AI suggestions failed. Your text is unchanged. Retry or fill in manually.'));
    } finally { setBusy(null); }
  }

  async function submit(remove: boolean) {
    if (!editor || busy || needsReview || (remove ? !editor.version : !ready)) return;
    if (remove && !window.confirm(t('確定下架？已建立的副本會保留，媒體網址仍可能可用。', 'Unpublish? Existing copies remain and media URLs may still work.'))) return;
    setBusy(remove ? 'remove' : 'publish');
    setError('');
    try {
      if (remove && editor.version) {
        await unpublishPlazaAction(canvasId, editor.version);
        setEditor({ ...editor, version: null, draft: null });
        toast.success(t('已從廣場下架', 'Removed from Canvas Plaza'));
      } else {
        const fields = { ...draft, title: draft.title.trim(), description: draft.description.trim() };
        const version = await publishPlazaAction(canvasId, {
          ...fields, revision: editor.revision, version: editor.version, confirmed,
        });
        setEditor({ ...editor, version, draft: fields });
        toast.success(t('已發佈至 Canvas 廣場', 'Published to Canvas Plaza'));
      }
    } catch {
      // A stale revision or publication version requires explicit review, never an automatic retry.
      setNeedsReview(true);
      setError(t('操作未完成，版本可能已變更。請重新載入並檢查最新內容。', 'Action failed. The version may have changed. Reload and review the latest content.'));
    } finally { setConfirmed(false); setBusy(null); }
  }

  return <section className="mt-4 space-y-2 rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold"><GalleryHorizontalEnd size={15} />{t('Canvas 廣場', 'Canvas Plaza')}</h3>
      <button type="button" className={button} disabled={!!busy} onClick={() => {
        if (editor && !needsReview) { setEditor(null); setError(''); }
        else void load();
      }}>{busy === 'load' ? t('儲存並載入中…', 'Saving and loading…') : needsReview ? t('重新載入', 'Reload') : editor ? t('收合', 'Close') : t('管理發佈', 'Manage publishing')}</button>
    </div>
    <p className="leading-5 text-white/60">{t('廣場展示發佈時的快照。後續修改須更新發佈才會公開。', 'The Plaza shows a snapshot. Later edits stay private until you publish an update.')}</p>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {editor && <fieldset disabled={!!busy || needsReview} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-white/75">{editor.version ? t('已發佈', 'Published') : t('尚未發佈', 'Unpublished')}</span>
        {editor.version && <button type="button" className={`${button} text-rose-300`} onClick={() => void submit(true)}>{busy === 'remove' ? '…' : t('下架', 'Unpublish')}</button>}
      </div>
      {!images.length ? <p role="status">{t('請先在畫布準備至少一個有圖片的節點作為封面。', 'Add an image to a canvas node for the cover first.')}</p> : <>
        <button type="button" onClick={suggest} className={`${button} flex items-center gap-2`}><Sparkles size={14} />{busy === 'suggest' ? t('填寫中…', 'Writing…') : t('AI 填寫標題與描述', 'Suggest title and description')}</button>
        <label className="block">{t('標題', 'Title')}<input required maxLength={120} className={input} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <label className="block">{t('描述', 'Description')}<textarea required maxLength={2000} rows={3} className={input} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
        <CanvasPlazaMedia choices={editor.choices} isZh={isZh} coverId={draft.coverId} resultId={draft.resultId}
          onPick={(field, id) => { setDraft({ ...draft, [field]: id }); setConfirmed(false); }} />
        <p className="leading-5 text-amber-200">{t('請先檢查畫布。所有提示詞、文字和可複用設定都會公開。媒體只展示所選封面與成果。', 'Review your canvas first. All prompts, text and reusable settings will be public. Only the selected cover and result media will be shown.')}</p>
        <label className="flex items-start gap-2 leading-5"><input type="checkbox" className="mt-1 accent-[#c6f24b]" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{t('我確認有權公開所選封面與成果，包括協作者提供的素材。', 'I have the right to publish the selected cover and result, including material provided by collaborators.')}</label>
        <button type="button" disabled={!ready || !!busy} className="w-full rounded-lg bg-[#c6f24b] px-3 py-2 font-bold text-black disabled:opacity-40" onClick={() => void submit(false)}>
          {busy === 'publish' ? t('發佈中…', 'Publishing…') : editor.version ? t('更新發佈', 'Publish update') : t('發佈至廣場', 'Publish to Plaza')}
        </button>
      </>}
    </fieldset>}
  </section>;
}
