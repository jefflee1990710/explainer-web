'use client';

import { CanvasEmailVerification } from '@/app/app/canvas/canvas-email-verification';

export function WelcomeVerification({ zh }: { zh: boolean }) {
  return <>
    <h2 className="text-2xl font-bold">{zh ? '驗證電郵，獲得 US$1' : 'Verify your email for $1'}</h2>
    <p className="my-4 text-sm leading-6 text-white/75">{zh ? '打開驗證信內的連結，再回來確認。系統會自動將 US$1 加入一般餘額，毋須另外申領。' : 'Open the verification link in your inbox, then confirm below. We’ll add US$1 to your regular balance automatically.'}</p>
    <CanvasEmailVerification isZh={zh} onVerified={() => window.location.reload()} />
  </>;
}
