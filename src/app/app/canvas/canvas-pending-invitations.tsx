"use client";

// Invitations require explicit acceptance; merely opening a mail link grants no access.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PendingCanvasInvitationDto } from "@/model/canvas-sharing";
import { listPendingCanvasInvitationsAction, respondCanvasInvitationAction } from "@/presentation/actions/canvas-sharing";
import { sharingError } from "./canvas-share-dialog";
import { canvasPageHref } from "./canvas-href";
import { CanvasEmailVerification } from "./canvas-email-verification";

export function CanvasPendingInvitations({ isZh }: { isZh: boolean }) {
  const router = useRouter();
  const [invitations, setInvitations] = useState<PendingCanvasInvitationDto[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const load = useCallback(async () => listPendingCanvasInvitationsAction(), []);
  useEffect(() => {
    let alive = true;
    void load().then((result) => {
      if (!alive) return;
      if (result.ok) setInvitations(result.data);
      else if (result.code === "unverified_email") { setUnverified(true); setError(sharingError(result.code, isZh)); }
    }).catch(() => {});
    return () => { alive = false; };
  }, [load, isZh]);
  async function respond(invitationId: string, response: "accept" | "decline") {
    if (busy) return;
    setBusy(invitationId); setError("");
    try {
      const params = new URLSearchParams(window.location.search);
      const token = params.get("invitation") === invitationId ? params.get("token") ?? undefined : undefined;
      const result = await respondCanvasInvitationAction({ invitationId, response, token });
      if (!result.ok) { setError(sharingError(result.code, isZh)); return; }
      setInvitations((items) => items.filter((item) => item.id !== invitationId));
      if (response === "accept") {
        // Keep locale and other preferences, not the consumed invitation credentials.
        params.delete("invitation");
        params.delete("token");
        router.push(canvasPageHref(result.data.canvasId, params));
        router.refresh();
      }
    } catch { setError(isZh ? "連線失敗，請重試。" : "Connection failed. Please retry."); }
    finally { setBusy(null); }
  }
  if (!invitations.length && !error) return null;
  return <section aria-label={isZh ? "畫布邀請" : "Canvas invitations"} className="shrink-0 border-b border-[#c6f24b]/20 bg-[#151c16] px-4 py-3 text-white">
    <p className="text-xs font-semibold text-[#c6f24b]">{isZh ? "畫布分享邀請" : "Canvas invitations"}</p>
    {error ? <p role="alert" className="mt-1 text-xs text-rose-300">{error}</p> : null}
    {unverified ? <CanvasEmailVerification isZh={isZh} onVerified={() => { void load().then((result) => { if (result.ok) { setUnverified(false); setError(''); setInvitations(result.data); router.refresh(); } }); }} /> : null}
    <div className="max-h-44 overflow-y-auto">{invitations.map((item, index) => <div key={item.id} className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="mr-auto">{isZh ? `共享畫布邀請 ${index + 1}` : `Shared canvas invitation ${index + 1}`} <span className="text-white/40">· {isZh ? "到期 " : "Expires "}{new Date(item.expiresAt).toLocaleDateString()}</span></span>
      <button disabled={busy !== null} type="button" onClick={() => void respond(item.id, "decline")} className="rounded-lg border border-white/15 px-3 py-1.5 disabled:opacity-40">{isZh ? "婉拒" : "Decline"}</button>
      <button disabled={busy !== null} type="button" onClick={() => void respond(item.id, "accept")} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 font-bold text-[#11141b] disabled:opacity-40">{isZh ? "接受邀請" : "Accept invitation"}</button>
    </div>)}</div>
  </section>;
}
