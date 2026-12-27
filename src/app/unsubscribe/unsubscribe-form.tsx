"use client";

import { useState } from "react";
import { unsubscribeByTokenAction } from "@/presentation/actions/unsubscribe";

// Email landing: one explicit button so a prefetch cannot opt the reader out.
export function UnsubscribeForm({
  token,
  email,
  already,
  zh,
}: {
  token: string;
  email: string;
  already: boolean;
  zh: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(already);
  const [error, setError] = useState("");

  async function onUnsubscribe() {
    setPending(true);
    setError("");
    const result = await unsubscribeByTokenAction(token);
    setPending(false);
    if (!result.ok) {
      setError(zh ? "這條退訂連結無效或已過期。" : "This unsubscribe link is invalid.");
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <p role="status" className="text-base leading-7 text-white/80">
        {zh
          ? `${email} 已退訂 Scro 行銷電郵。帳戶通知仍會照常寄出。`
          : `${email} is unsubscribed from Scro marketing emails. Account notices will still be sent.`}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-base leading-7 text-white/80">
        {zh
          ? `按下退訂後，${email} 不會再收到 Scro 行銷電郵。`
          : `After you unsubscribe, ${email} will stop receiving Scro marketing emails.`}
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() => void onUnsubscribe()}
        className="inline-flex rounded-full bg-[#c6f24b] px-6 py-3 font-bold text-black hover:brightness-110 disabled:opacity-60"
      >
        {pending ? (zh ? "處理中…" : "Working…") : zh ? "退訂" : "Unsubscribe"}
      </button>
      {error ? <p role="alert" className="text-sm text-[#ffb4a8]">{error}</p> : null}
    </div>
  );
}
