import { LandingTracker } from '@/presentation/components/analytics/landing-tracker';
import type { Metadata } from 'next';
import { PolicyLayout } from '@/presentation/components/legal/policy-layout';
import Link from 'next/link';
import { getAuthSession, requireAppUser } from '@/service/auth';
import { WelcomeVerification } from './welcome-verification';
import { trialHostnames } from '@/service/billing/trial-turnstile';
import { getRequestLocale } from '@/util/i18n/request-locale';
import { TrialClaim } from './trial-claim';
import { TrialAuth } from './trial-auth';
import { TrialTimeline } from './trial-timeline';

export const metadata: Metadata = { title: 'Free Trial | Scro', description: 'Claim US$1 in free Scro credits with no expiry or contest requirement.' };

export default async function FreeTrialPage() {
  const zh = (await getRequestLocale()).startsWith('zh');
  const session = await getAuthSession();
  const user = session ? await requireAppUser() : null;
  const signedIn = Boolean(user);
  // Only show the claim widget when the server can accept requests.
  const configured = Boolean(process.env.TRIAL_START_AT && Date.parse(process.env.TRIAL_START_AT) <= +new Date()
    && trialHostnames().length && process.env.TRIAL_HASH_SALT && process.env.TURNSTILE_SECRET_KEY && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  return <PolicyLayout>
    <main className="mx-auto grid max-w-6xl items-start gap-x-16 gap-y-8 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_26rem] lg:py-16">
      <LandingTracker page="/free-trial" />
      <div>
        <p className="font-mono text-sm tracking-widest text-[#c6f24b]">SCRO / $1 AI VIDEO CHALLENGE</p>
        <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-6xl">
          {zh ? '領取 US$1，立即創作。' : 'Create with $1.'}<br />
          <span className="text-[#c6f24b]">{zh ? '挑戰贏取 US$100 額度。' : 'Win $100 in credits.'}</span>
        </h1>
        <p className="mt-5 max-w-lg leading-7 text-white/75">{zh ? '新帳戶驗證電郵即送 US$1，不參賽也可以用。投稿通過審核再送 US$1，兩筆額度均無到期日。' : 'New accounts get $1 after email verification, no contest required. Earn another $1 when your entry is approved. Neither credit expires.'}</p>
        <a href="#claim" data-landing-cta="start" className="mt-6 inline-flex rounded-full bg-[#c6f24b] px-6 py-3 font-bold text-black hover:brightness-110">{zh ? '立即開始' : 'Start now'} ↓</a>
      </div>
      <section id="claim" aria-label={zh ? '領取免費額度' : 'Claim free credit'} className="min-w-0 scroll-mt-36 rounded-3xl border border-white/15 bg-[#13161c] p-5 sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {!user ? <>
          <p className="mb-5 text-sm leading-6 text-white/75">{zh ? '註冊或登入後會回到這裡。舊帳戶也可以查看領取資格。' : 'Sign in or register to return here. Existing accounts can check eligibility too.'}</p>
          <TrialAuth zh={zh} />
        </> : user.welcomeCreditGrantedAt ? <>
          <h2 className="text-2xl font-bold">{zh ? 'US$1 試用金已發放' : 'Your $1 has been credited'}</h2>
          <Link className="mt-5 inline-block rounded-full bg-[#c6f24b] px-6 py-3 font-bold text-black" href="/app/canvas">{zh ? '開啟 Canvas 創作' : 'Create in Canvas'} →</Link>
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
