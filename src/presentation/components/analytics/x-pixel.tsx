"use client";

import Script from "next/script";

const X_SIGN_UP_EVENT = "tw-rnvag-rojjh";

type Twq = (...args: unknown[]) => void;

// Shared root loader: Next.js runs this base pixel once after hydration.
export function XPixel() {
  return (
    <Script id="x-conversion-tracking" strategy="afterInteractive">
      {`
!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments);
},s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',
a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');
twq('config','rnvag');
      `}
    </Script>
  );
}

// Fire once after a new account is created. Login must not call this.
export function trackXSignUp(input: { conversionId: string; email?: string | null }) {
  if (typeof window === "undefined") return;
  const twq = (window as Window & { twq?: Twq }).twq;
  if (typeof twq !== "function") return;
  const payload: { conversion_id: string; email_address?: string } = {
    conversion_id: input.conversionId,
  };
  const email = input.email?.trim();
  if (email) payload.email_address = email;
  twq("event", X_SIGN_UP_EVENT, payload);
}
