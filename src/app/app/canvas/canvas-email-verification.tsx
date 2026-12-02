"use client";

import { useState } from "react";
import { reload, sendEmailVerification } from "firebase/auth";
import { firebaseAuth } from "@/presentation/components/auth/firebase-client";

// Verification is explicit, and its return URL retains the invitation destination.
export function CanvasEmailVerification({ isZh, onVerified }: { isZh: boolean; onVerified: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function verify(send: boolean) {
    setBusy(true);
    try {
      const auth = firebaseAuth();
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) throw new Error("sign-in-required");
      await reload(user);
      if (user.emailVerified) { onVerified(); return; }
      if (send) {
        await sendEmailVerification(user, { url: window.location.href });
        setMessage(isZh ? "驗證信已寄出，請檢查信箱後按「已完成驗證」。" : "Verification sent. Check your inbox, then confirm below.");
      } else setMessage(isZh ? "尚未完成驗證，請先點擊信中的連結。" : "Please open the verification link in your email first.");
    } catch {
      setMessage(isZh ? "無法完成驗證，請重新登入後重試；寄送過於頻繁時請稍後再試。" : "Please sign in again and retry. If rate limited, wait before resending.");
    } finally { setBusy(false); }
  }
  return <div className="mt-2 text-xs">
    <button type="button" disabled={busy} onClick={() => void verify(true)} className="mr-3 rounded-lg border border-white/20 px-3 py-1.5 disabled:opacity-40">{isZh ? "寄送／重寄驗證信" : "Send / resend verification"}</button>
    <button type="button" disabled={busy} onClick={() => void verify(false)} className="rounded-lg border border-white/20 px-3 py-1.5 disabled:opacity-40">{isZh ? "已完成驗證" : "I've verified my email"}</button>
    {message ? <p role="status" className="mt-2 text-white/70">{message}</p> : null}
  </div>;
}
