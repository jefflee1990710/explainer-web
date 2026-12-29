"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from 'next/navigation';
import { reload, sendEmailVerification } from "firebase/auth";
import { firebaseAuth } from "@/presentation/components/auth/firebase-client";
import { claimTrialAction } from "@/presentation/actions/free-trial";
import { trialClaimMessage } from './trial-claim-message';

declare global { interface Window { turnstile?: { render: (el: HTMLElement, opts: { sitekey: string; size: 'flexible'; action: string; callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void }) => string; remove: (id: string) => void; reset: (id: string) => void } } }
export function TrialClaim({ isZh }: { isZh: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null); const widget = useRef<string | undefined>(undefined); const token = useRef(""); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  useEffect(() => { const id = localStorage.getItem("scro-trial-device") ?? crypto.randomUUID().replaceAll("-", ""); localStorage.setItem("scro-trial-device", id); }, []);
  const [verificationFailed, setVerificationFailed] = useState(false);
  useEffect(() => () => {
    if (widget.current) window.turnstile?.remove(widget.current);
    widget.current = undefined;
  }, []);
  function failVerification() {
    token.current = '';
    setReady(false);
    setVerificationFailed(true);
  }
  function mount() {
    if (!box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, {
      sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!, size: 'flexible', action: 'claim_trial',
      callback: value => {
        token.current = value;
        setVerificationFailed(false);
        setReady(Boolean(value));
      },
      'expired-callback': () => { token.current = ''; setReady(false); },
      'error-callback': failVerification,
    });
  }
  async function claim() {
    setBusy(true);
    setMessage('');
    try {
      const auth = firebaseAuth();
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) { router.push('/sign-up?next=%2Ffree-trial'); return; }
      await reload(user);
      if (!user.emailVerified) {
        await sendEmailVerification(user, { url: window.location.href });
        setMessage(isZh ? '驗證信已寄出，請完成驗證後再試。' : 'Verification email sent. Complete it and try again.');
        return;
      }
      const device = localStorage.getItem('scro-trial-device') ?? '';
      const result = await claimTrialAction(token.current, device);
      // Expected restrictions are results, not exceptions that lose their localized message.
      if (!result.ok) { setMessage(trialClaimMessage(result.code, isZh)); return; }
      // A hash-only navigation would leave the old claim form mounted.
      window.history.replaceState(window.history.state, '', result.canvasUrl);
      window.location.reload();
    } catch {
      setMessage(trialClaimMessage(undefined, isZh));
    } finally {
      setBusy(false);
      token.current = '';
      setReady(false);
      if (widget.current) window.turnstile?.reset(widget.current);
    }
  }
  return <><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={mount} onError={failVerification} /><div ref={box} />
    {verificationFailed && <p role="alert">{isZh ? '驗證失敗，請重新載入頁面。' : 'Verification failed. Please reload the page.'}</p>}
    <button className="mt-5 w-full cursor-pointer rounded-full bg-[#c6f24b] px-4 py-3 font-bold text-black hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50" type="button" disabled={busy || !ready} onClick={() => void claim()}>{busy ? (isZh ? '處理中…' : 'Processing…') : (isZh ? '領取 US$1 並開始創作' : 'Claim $1 and start creating')}</button>{message && <p className="mt-4 text-sm leading-6 text-amber-200" role="status">{message}</p>}</>;
}
