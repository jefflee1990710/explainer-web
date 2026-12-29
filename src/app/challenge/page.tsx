import { LandingTracker } from '@/presentation/components/analytics/landing-tracker';
import Link from 'next/link';
import { PolicyLayout } from '@/presentation/components/legal/policy-layout';
import { getRequestLocale } from '@/util/i18n/request-locale';
import { getAuthSession } from '@/service/auth';
import { campaign, gallery } from '@/service/challenge/entries';
import { EntryForm } from './entry-form';
import { EntryTimeline } from './entry-timeline';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The $1 AI Video Challenge | Scro', robots: { index: false } };

export default async function ChallengePage({ searchParams }: { searchParams: Promise<{ result?: string; job?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; twclid?: string }> }) {
  const { job, result, utm_source, utm_medium, utm_campaign, twclid } = await searchParams;
  const next = typeof job === 'string' && /^[a-f\d]{24}$/i.test(job) ? `/challenge?job=${job}#entry` : '/challenge';
  const trial = new URLSearchParams();
  for (const [key, value] of [['utm_source', utm_source], ['utm_medium', utm_medium], ['utm_campaign', utm_campaign], ['twclid', twclid]] as const) {
    if (value) trial.set(key, value);
  }
  const trialHref = `/free-trial${trial.size ? `?${trial}` : ''}#claim`;
  const zh = (await getRequestLocale()).startsWith('zh');
  const event = campaign();
  if (!event) return <PolicyLayout><main className="mx-auto w-full max-w-5xl px-6 py-20">
    <h1 className="text-3xl font-bold">{zh ? '比賽已停用' : 'Competition disabled'}</h1>
    <p className="mt-4">{zh ? '目前不接受投稿。US$1 免費試用仍然開放。' : 'Entries are not being accepted. The US$1 free trial remains available.'}</p>
    <Link href={trialHref} className="mt-6 inline-block font-semibold text-[#c6f24b] underline">{zh ? '免費試用' : 'Free trial'}</Link>
  </main></PolicyLayout>;
  const now = event.now;
  const closed = event && now >= event.end;
  const posts = event && now >= event.from ? await gallery() : [];
  const criteria = zh ? ['原創性', '視覺表現', '故事表達', '預算運用'] : ['Originality', 'Visual craft', 'Storytelling', 'Budget use'];
  return <PolicyLayout><main className="mx-auto w-full max-w-5xl px-6 py-20">
    <LandingTracker page="/challenge" />
    <p className="font-mono text-sm tracking-widest text-[#c6f24b]">SCRO / AI VIDEO CHALLENGE</p>
    <h1 className="mt-6 text-5xl font-bold tracking-tight md:text-8xl">{zh ? '用 US$1 創作。' : '$1 to create.'}<br/><span className="text-[#c6f24b]">{zh ? '贏 US$100 額度。' : '$100 in credits to win.'}</span></h1>
    <p className="my-6 max-w-2xl text-lg text-white/75">{zh ? '一位優勝者可獲 US$100 Scro 額度，有效期 12 個月，不可兌現或轉讓。毋須購買。' : 'One winner gets US$100 in Scro credits, valid for 12 months. No cash value, no transfers, no purchase necessary.'}</p>
    <div className="mb-8 flex flex-wrap gap-3">
      <Link href={trialHref} data-landing-cta="signup" className="inline-block rounded-full bg-[#c6f24b] px-6 py-3 font-bold text-black">{zh ? '新帳戶領取 US$1' : 'New accounts: claim US$1'}</Link>
      <Link href={trialHref} className="inline-block rounded-full border border-white/30 px-6 py-3 font-bold text-white">{zh ? '現有帳戶：查看領取資格' : 'Existing accounts: check eligibility'}</Link>
    </div>
    <p className="mb-8 text-sm">{!event ? (zh ? '活動預覽 · 日期及條款待公布，尚未接受投稿。' : 'Preview · Dates and rules to come. Entries are not open.') : closed ? (zh ? '已截止' : 'Entries closed') : <>{event.open ? (zh ? '截止' : 'Closes') : (zh ? '開始' : 'Starts')} · {new Date(event.open ? event.end : event.from).toISOString()} · {Math.ceil(((event.open ? event.end : event.from) - now) / 3600000)} {zh ? '小時內' : 'hours or less'}</>}</p>
    <p className="mb-4 max-w-2xl">{zh ? '作品通過人工審核後，每個帳戶可額外獲得一次 US$1 永久參賽額度。作品的生成費用上限仍為 US$1。' : 'Once your entry passes manual review, you get an extra US$1 in permanent credits, once per account. The generation budget stays at US$1.'}</p>
    <p className="mb-3 text-white/75">{zh ? '新帳戶完成電郵驗證後會自動獲得 US$1 起始額度。符合資格的現有帳戶須手動領取。' : 'New accounts automatically get US$1 in starting credits after email verification. Eligible existing accounts must claim them manually.'}</p>
    <EntryTimeline zh={zh} />
    <h2 className="text-2xl font-semibold">{zh ? '評審標準' : 'Judging criteria'}</h2>
    {criteria.map((label,i) => <p key={label} className="flex justify-between border-b border-white/15 py-3">{label}<strong>{[40,30,20,10][i]}%</strong></p>)}
    {event && <section className="mt-10"><h2 className="text-2xl font-semibold">{zh ? '正式條款' : 'Official rules'}</h2><p className="mt-3 whitespace-pre-line">{event.rules}</p></section>}
    {event?.open && (await getAuthSession() ? <EntryForm zh={zh} job={job} result={result}/> : <Link id="entry" className="mt-8 block underline" href={`/sign-in?next=${encodeURIComponent(next)}`}>{zh ? '登入投稿' : 'Sign in to enter'}</Link>)}
    <h2 className="mt-14 text-2xl font-semibold">{zh ? '參賽作品' : 'Entry gallery'}</h2>
    {!posts.length && <p className="mt-3 text-white/60">{zh ? '通過審核的作品將在此展示。' : 'Approved entries will appear here.'}</p>}
    <div className="mt-4 grid gap-6 sm:grid-cols-2">{posts.map((post,i) => (
      <article key={post.url}>
        <video controls playsInline preload="none" src={post.videoUrl} className="aspect-video w-full rounded-xl bg-black" />
        <a className="mt-3 block underline" href={post.url} target="_blank" rel="noopener noreferrer ugc">{closed && post.winner ? (zh ? '冠軍 · ' : 'Winner · ') : ''}{zh ? '查看 X 貼文' : 'View on X'} #{i+1}</a>
      </article>
    ))}</div>
  </main></PolicyLayout>;
}
