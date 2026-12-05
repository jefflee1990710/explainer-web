"use client";

import { Loader2 } from "lucide-react";

export function CanvasInviteForm({ isZh, busy, email, onEmail, onSubmit }: {
  isZh: boolean;
  busy: boolean;
  email: string;
  onEmail: (email: string) => void;
  onSubmit: () => void;
}) {
  return <form aria-busy={busy} className="mt-5 flex gap-2" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <input required disabled={busy} type="email" maxLength={254} value={email} onChange={(event) => onEmail(event.target.value)} aria-label={isZh ? "受邀者電子郵件" : "Invitee email"} placeholder="name@example.com" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-sm outline-none focus:border-[#c6f24b]/60 disabled:opacity-40" />
    <button disabled={busy || !email.trim()} className="flex items-center gap-2 rounded-lg bg-[#c6f24b] px-3 text-xs font-bold text-[#11141b] disabled:opacity-40">
      {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
      <span role="status">{busy ? (isZh ? "正在建立邀請…" : "Creating invitation…") : (isZh ? "邀請編輯者" : "Invite editor")}</span>
    </button>
  </form>;
}
