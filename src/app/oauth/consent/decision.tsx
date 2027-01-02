"use client";

import React, { useActionState, useEffect, useRef, type ReactNode } from "react";

export function Success({ callback, zh }: { callback: string; zh: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    const timer = window.setTimeout(() => window.location.replace(callback), 1500);
    return () => window.clearTimeout(timer);
  }, [callback]);
  return (
    <div role="status">
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-bold">
        {zh ? "登入成功" : "Signed in to Scro"}
      </h1>
      <p className="mt-4 leading-7 text-zinc-300">
        {zh
          ? "正在返回 Agent，請保持此視窗開啟。若未自動跳轉，請按下方按鈕。"
          : "Returning to your agent. Keep this window open. If nothing happens, continue below."}
      </p>
      <a
        href={callback}
        rel="noreferrer"
        className="mt-8 inline-flex min-h-12 items-center rounded-full bg-white px-6 font-semibold text-zinc-950 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
      >
        {zh ? "返回 Agent" : "Return to agent"}
      </a>
    </div>
  );
}

export function Decision({
  respond,
  zh,
  children,
}: {
  respond: (form: FormData) => Promise<string>;
  zh: boolean;
  children: ReactNode;
}) {
  const [callback, submit, pending] = useActionState(async (_: string, form: FormData) => respond(form), "");
  if (callback) return <Success callback={callback} zh={zh} />;
  return (
    <>
      {children}
      <form action={submit} className="mt-8 grid grid-cols-2 gap-3" aria-busy={pending}>
        <button
          disabled={pending}
          name="decision"
          value="deny"
          className="min-h-12 rounded-full border border-white/40 font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-60"
        >
          {zh ? "取消" : "Cancel"}
        </button>
        <button
          disabled={pending}
          name="decision"
          value="allow"
          className="min-h-12 rounded-full bg-white font-semibold text-zinc-950 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white disabled:opacity-60"
        >
          {zh ? "允許連接" : "Allow access"}
        </button>
      </form>
    </>
  );
}
