"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from 'next/navigation';
import { reload, sendEmailVerification } from "firebase/auth";
import { firebaseAuth } from "@/presentation/components/auth/firebase-client";
import { claimTrialAction } from "@/presentation/actions/free-trial";

declare global { interface Window { turnstile?: { render: (el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; "expired-callback": () => void }) => string; reset: (id: string) => void } } }
export function TrialClaim({ isZh }: { isZh: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null); const widget = useRef<string | undefined>(undefined); const token = useRef(""); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  useEffect(() => { const id = localStorage.getItem("scro-trial-device") ?? crypto.randomUUID().replaceAll("-", ""); localStorage.setItem("scro-trial-device", id); }, []);
  function mount() { if (box.current && window.turnstile && !widget.current) { widget.current = window.turnstile.render(box.current, { sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!, callback: (value) => { token.current = value; setReady(true); }, "expired-callback": () => { token.current = ""; setReady(false); } }); } }
  async function claim() { setBusy(true); try { const auth = firebaseAuth(); await auth.authStateReady(); const user = auth.currentUser; if (!user) { router.push('/sign-up?next=%2Ffree-trial'); return; } await reload(user); if (!user.emailVerified) { await sendEmailVerification(user, { url: window.location.href }); setMessage(isZh ? "驗證信已寄出，請完成驗證後再試。" : "Verification email sent. Complete it and try again."); return; } const device = localStorage.getItem("scro-trial-device") ?? ""; const result = await claimTrialAction(token.current, device); if (!result.ok) throw new Error(result.code); window.location.assign(result.canvasUrl); } catch { setMessage(isZh ? "目前無法領取，請稍後再試。" : "Unable to claim right now. Please try again later."); } finally { setBusy(false); token.current = ''; setReady(false); if (widget.current) window.turnstile?.reset(widget.current); } }
  return <><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" onReady={mount} /><div ref={box} /><button type="button" disabled={busy || !ready} onClick={() => void claim()}>{isZh ? "領取 $1 試用金" : "Claim $1 trial"}</button>{message && <p role="status">{message}</p>}</>;
}
