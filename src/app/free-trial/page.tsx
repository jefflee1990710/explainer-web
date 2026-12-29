import { LandingTracker } from '@/presentation/components/analytics/landing-tracker';
import type { Metadata } from 'next';
import { PolicyLayout } from '@/presentation/components/legal/policy-layout';
import Link from 'next/link';
import { getAuthSession, requireAppUser } from '@/service/auth';
import { WelcomeVerification } from './welcome-verification';
import { trialHostnames } from '@/service/billing/trial-turnstile';
import { getRequestLocale } from '@/util/i18n/request-locale';
import { TrialClaim } from './trial-claim';
import { resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { hasTrialGrant } from '@/service/billing/grant-welcome-credit';
import { affordableStarter, starterCost } from '@/service/canvas/core/starter-cards';
import { TrialStarter } from './trial-starter';
import { TrialAuth } from './trial-auth';
import { TrialTimeline } from './trial-timeline';

export const metadata: Metadata = { title: 'Free Trial | Scro', description: 'Claim US$1 in free Scro credits with no expiry or contest requirement.' };

export default async function FreeTrialPage() {
  const zh = (await getRequestLocale()).startsWith('zh');
  const session = await getAuthSession();
  const user = session ? await requireAppUser() : null;
  const signedIn = Boolean(user);
  const granted = user && await hasTrialGrant(user);
  const balance = user ? resolveUserUsdBalance(user).creditUsd : 0;
  const starter = granted ? affordableStarter(balance) : undefined;
  const videoCost = starterCost('first-video');
  // Only show the claim widget when the server can accept requests.
  const configured = Boolean(process.env.TRIAL_START_AT && Date.parse(process.env.TRIAL_START_AT) <= +new Date()
    && trialHostnames().length && process.env.TRIAL_HASH_SALT && process.env.TURNSTILE_SECRET_KEY && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  return <PolicyLayout>
    <main className="mx-auto grid max-w-6xl items-start gap-x-16 gap-y-8 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_26rem] lg:py-16">
      <LandingTracker page="/free-trial" />
      <div>
        <p className="font-mono text-sm tracking-widest text-[#c6f24b]">SCRO / FREE TRIAL</p>
        <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-6xl">
          {zh ? '製作你的第一支' : 'Make your first'}{' '}
          <span className="text-[#c6f24b]">{zh ? 'AI 短片' : 'AI video'}</span>
        </h1>
        <p className="mt-5 max-w-lg leading-7 text-white/85">{zh ? `新帳戶驗證電郵後可獲 US$1。用範本生成一張圖片，再製成 5 秒影片，預估共 US$${videoCost}。` : `Verify a new account to get US$1. Generate an image and turn it into a 5-second video with the starter template for an estimated US$${videoCost} total.`}</p>
        <a href="#claim" data-landing-cta="start" className="mt-5 inline-flex rounded-full bg-[#c6f24b] px-6 py-3 font-bold text-black hover:brightness-110">{granted ? (zh ? '查看可用範本' : 'View starter options') : (zh ? '開始免費試用' : 'Start free trial')} ↓</a>
        <p className="mt-4 text-sm leading-6 text-white/70">{zh ? '額度不設期限，毋須參賽。也可參加 US$100 創作挑戰，投稿通過審核再獲 US$1。' : 'Credits never expire. The $100 challenge is optional. Earn another $1 for an approved entry.'}</p>
      </div>
      <section id="claim" aria-label={zh ? '領取免費額度' : 'Claim free credit'} className="min-w-0 scroll-mt-36 rounded-3xl border border-white/15 bg-[#13161c] p-5 sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {!user ? <>
          <p className="mb-5 text-sm leading-6 text-white/75">{zh ? '註冊或登入後會回到這裡。舊帳戶也可以查看領取資格。' : 'Sign in or register to return here. Existing accounts can check eligibility too.'}</p>
          <TrialAuth zh={zh} />
        </> : granted ? <>
          <h2 className="text-2xl font-bold">{zh ? '試用金已發放' : 'Trial credit received'}</h2>
          <p className="mt-3">{zh ? '目前餘額' : 'Current balance'}: US${balance}</p>
          {starter ? <>
            <p className="mt-3 text-sm leading-6 text-white/80">{starter.id === 'ai-images' && (zh ? '餘額不足以製作整支影片，可先生成圖片。' : 'Your balance covers an image instead of the full video. ')}
              {zh ? `預估費用 US$${starter.cost}。開啟範本免費，確認報價並手動執行後才扣款。` : `Estimated cost: US$${starter.cost}. Opening the template is free. Review the quote before running it manually.`}</p>
            <TrialStarter id={starter.id} zh={zh} />
          </> : <p className="mt-3">{zh ? '餘額不足以執行入門範本。' : 'Insufficient balance for a starter.'} <Link className="underline" href="/app/usage">{zh ? '加值' : 'Add credits'}</Link></p>}
          <Link className="mt-4 inline-block py-2 underline" href="/app/canvas">{zh ? '前往 Canvas 首頁' : 'Go to Canvas dashboard'} →</Link>
        </> : user.welcomeCreditPending ? <WelcomeVerification zh={zh} /> : user.welcomeCreditPending === false ? <p role="status">
          {zh ? '此帳戶或電郵已使用過試用優惠，不能重複領取。' : 'This account or email has already used the welcome offer.'}
        </p> : configured ? <>
          <h2 className="mb-3 text-2xl font-bold">{zh ? '領取 US$1 免費額度' : 'Claim your free $1'}</h2>
          <p className="mb-5 text-sm text-white/70">{zh ? '完成安全驗證，然後按下領取。' : 'Complete the security check, then claim your credit.'}</p>
          <TrialClaim isZh={zh} />
        </> : <p role="status">{zh ? '暫未開放領取，請稍後再試。' : 'Claims are currently unavailable. Please check back later.'}</p>}
      </section>
      <div className="min-w-0 lg:col-start-1">
        <figure>
          <video controls playsInline preload="none" data-landing-demo="true" poster="/trial-sailboat.webp" aria-label={zh ? '紙船示範短片' : 'Paper sailboat example'} className="aspect-video w-full rounded-2xl bg-black" src="https://9he1njomuxtmv8tb.public.blob.vercel-storage.com/marketing/scro-dollar-C-N4ZwQtKN3wilPc1qbY3T3jrlKiCRwS.mp4" />
          <figcaption className="mt-3 text-sm text-white/65">Muse Video 2 · 720p · 5s · {zh ? '單次生成 US$0.72' : 'US$0.72 per generation'}</figcaption>
        </figure>
        <TrialTimeline zh={zh} signedIn={signedIn} />
      </div>
    </main>
  </PolicyLayout>;
}
