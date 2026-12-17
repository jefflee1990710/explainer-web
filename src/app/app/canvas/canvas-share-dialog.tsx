"use client";

// Membership management uses server-verified roles, never the list badge as authorization.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { CanvasPlazaPanel } from './canvas-plaza-panel';
import { CanvasPublicLinkPanel } from './canvas-public-link-panel';
import { CanvasReviewPanel } from './canvas-review-panel';
import { CanvasShareTabs } from "./canvas-share-tabs";
import { CanvasInviteForm } from "./canvas-invite-form";
import type { CanvasSharingDto, CanvasSharingErrorCode } from "@/model/canvas-sharing";
import { getCanvasSharingAction, inviteCanvasEditorAction, removeCanvasEditorAction, revokeCanvasInvitationAction } from "@/presentation/actions/canvas-sharing";

export function sharingError(code: CanvasSharingErrorCode, isZh: boolean) {
  if (code === "unverified_email") return isZh ? "請先驗證登入帳號的電子郵件，再重新整理。" : "Verify your account email, then refresh.";
  if (code === "delivery_failed") return isZh ? "邀請郵件傳送失敗，請稍後重試。" : "Invitation delivery failed. Please retry.";
  if (code === "rate_limited") return isZh ? "邀請過於頻繁，請稍後重試。" : "Too many invitations. Please try later.";
  return isZh ? "無法完成操作，邀請可能已失效或你已沒有存取權。" : "Unable to complete this action. The invitation or access may no longer be available.";
}

export function CanvasShareDialog({ canvasId, isZh, onClose, saveBeforePlaza }: { canvasId: string; isZh: boolean; onClose: () => void; saveBeforePlaza: () => Promise<void> }) {
  const [sharing, setSharing] = useState<CanvasSharingDto | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const submitting = useRef(false);
  const load = useCallback(async () => {
    const result = await getCanvasSharingAction(canvasId);
    if (!alive.current) return;
    if (result.ok) { setSharing(result.data); setError(""); }
    else setError(sharingError(result.code, isZh));
  }, [canvasId, isZh]);
  useEffect(() => {
    alive.current = true;
    void Promise.resolve().then(load).catch(() => { if (alive.current) setError(isZh ? "無法載入分享設定" : "Could not load sharing"); });
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab") return;
      const items = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, select:not(:disabled), video[controls], [tabindex="0"]');
      // Inactive panels remain mounted to preserve drafts.
      const visible = Array.from(items ?? []).filter(item => item.tabIndex >= 0 && item.getClientRects().length);
      if (!visible.length) return;
      const first = visible[0], last = visible[visible.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", key);
    return () => { alive.current = false; window.removeEventListener("keydown", key); previous?.focus(); };
  }, [load, onClose, isZh]);
  const hasSending = sharing?.role === "owner" && sharing.invitations.some((item) => item.status === "sending");
  useEffect(() => {
    if (!hasSending) return;
    const timer = window.setInterval(() => { void load().catch(() => {}); }, 2500);
    return () => window.clearInterval(timer);
  }, [hasSending, load]);
  async function mutate(work: () => Promise<{ ok: true } | { ok: false; code: CanvasSharingErrorCode }>, invited = false) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError("");
    try {
      const result = await work();
      if (!alive.current) return;
      if (!result.ok) { setError(sharingError(result.code, isZh)); return; }
      if (invited) { setEmail(""); toast.success(isZh ? "邀請已建立，郵件正在背景寄送" : "Invitation created. Email is being sent in the background."); }
      await load();
    } catch { if (alive.current) setError(isZh ? "連線失敗，請重試。" : "Connection failed. Please retry."); }
    finally { submitting.current = false; if (alive.current) setBusy(false); }
  }
  const button = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/75 hover:bg-white/8 disabled:opacity-40";
  const editorInfo = <p className="mt-4 text-xs leading-5 text-white/50">{isZh ? "編輯者可修改及執行畫布。開始生成的人使用自己的 USD Credit；資料夾與私人素材庫不會分享。" : "Editors can edit and run this canvas. Whoever starts generation pays with their own USD Credit. Folders and private libraries stay private."}</p>;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="canvas-share-title" onClick={(event) => event.stopPropagation()} className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/15 bg-[#10141c] p-5 text-white shadow-2xl outline-none">
        <div className="flex items-center justify-between"><h2 id="canvas-share-title" className="text-base font-semibold">{isZh ? "分享畫布" : "Share canvas"}</h2><button type="button" onClick={onClose} aria-label={isZh ? "關閉" : "Close"} className={button}><X size={16} /></button></div>
        {sharing?.role === "editor" && editorInfo}
        {error ? <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p> : null}
        {!sharing && !error ? <Loader2 className="mx-auto my-6 animate-spin" aria-label="Loading" /> : null}
        {sharing?.role === "owner" ? <CanvasShareTabs
          isZh={isZh}
          links={<div id="canvas-share-links" className="space-y-3">
            <CanvasPublicLinkPanel canvasId={canvasId} isZh={isZh} />
            <CanvasReviewPanel key={canvasId} canvasId={canvasId} isZh={isZh} sharing />
          </div>}
          plaza={<CanvasPlazaPanel canvasId={canvasId} isZh={isZh} saveBeforePlaza={saveBeforePlaza} />}
          members={<>
          {editorInfo}
          <CanvasInviteForm isZh={isZh} busy={busy} email={email} onEmail={setEmail} onSubmit={() => { void mutate(() => inviteCanvasEditorAction(canvasId, email.trim()), true); }} />
          <h3 className="mt-5 text-xs font-semibold text-white/60">{isZh ? "成員" : "Members"}</h3>
          <p className="mt-2 text-sm">{isZh ? "你 · 擁有者" : "You · Owner"}</p>
          {sharing.editors.map((editor) => <div key={editor.userId} className="mt-2 flex items-center justify-between gap-2"><span className="text-sm">{editor.email ?? editor.userId}</span><button type="button" disabled={busy} className={button} onClick={() => { if (window.confirm(isZh ? "移除此編輯者的存取權？" : "Remove this editor's access?")) void mutate(() => removeCanvasEditorAction(canvasId, editor.userId)); }}>{isZh ? "移除" : "Remove"}</button></div>)}
          <h3 className="mt-5 text-xs font-semibold text-white/60">{isZh ? "等待接受" : "Pending invitations"}</h3>
          {sharing.invitations.filter((item) => item.status === "pending" || item.status === "sending" || item.status === "send_failed").map((item) => <div key={item.id} className="mt-2 flex items-center justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm">{item.email}</p><p className="text-[11px] text-white/40">{isZh ? "到期：" : "Expires: "}{new Date(item.expiresAt).toLocaleDateString()}</p>{item.status === "sending" ? <p role="status" className="mt-1 flex items-center gap-1 text-xs text-white/60"><Loader2 size={12} className="animate-spin" aria-hidden="true" />{isZh ? "郵件寄送中…" : "Sending email…"}</p> : item.status === "send_failed" ? <p role="status" className="mt-1 text-xs text-rose-300">{isZh ? "郵件寄送失敗，請重試" : "Email delivery failed. Please retry."}</p> : null}</div><div className="flex gap-2">{item.status === "send_failed" ? <button type="button" disabled={busy} className={button} onClick={() => void mutate(async () => { const revoked = await revokeCanvasInvitationAction(canvasId, item.id); return revoked.ok ? inviteCanvasEditorAction(canvasId, item.email) : revoked; }, true)}>{isZh ? "重試" : "Retry"}</button> : null}<button type="button" disabled={busy} className={button} onClick={() => void mutate(() => revokeCanvasInvitationAction(canvasId, item.id))}>{isZh ? "撤回" : "Revoke"}</button></div></div>)}
          {!sharing.invitations.some((item) => item.status === "pending" || item.status === "sending" || item.status === "send_failed") ? <p className="mt-2 text-xs text-white/40">{isZh ? "沒有待處理的邀請" : "No pending invitations"}</p> : null}
          </>}
        /> : sharing ? <p className="mt-5 rounded-lg bg-white/5 p-3 text-sm text-white/75">{isZh ? `你是編輯者。此畫布有 1 位擁有者及 ${sharing.editorCount} 位編輯者；只有擁有者可以管理分享。` : `You are an editor. This canvas has 1 owner and ${sharing.editorCount} editors. Only the owner can manage sharing.`}</p> : null}
      </div>
    </div>, document.body,
  );
}
