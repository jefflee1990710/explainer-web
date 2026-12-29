import Link from 'next/link';
import { campaign } from '@/service/challenge/entries';

export function TrialTimeline({ zh, signedIn }: { zh: boolean; signedIn: boolean }) {
  const event = campaign();
  if (!event) return null;
  const closed = event && event.now >= event.end;
  const date = event && new Intl.DateTimeFormat(zh ? 'zh-HK' : 'en-GB', {
    timeZone: 'Asia/Hong_Kong', dateStyle: 'medium', timeStyle: 'short',
  }).format(event.open || closed ? event.end : event.from);
  const steps = zh ? [
    [signedIn ? '準備 US$1 創作額度' : '登入或註冊', '新帳戶驗證電郵後自動入帳；符合資格的舊帳戶可手動領取一次。'],
    ['在 Canvas 製作原創影片', '確認每次報價，作品的生成費用合計不超過 US$1。'],
    ['公開發佈到 X', '在原片按「參加 $100 挑戰」，下載原片並加上 #ScroChallenge 發佈。'],
    ['提交貼文連結', '到比賽頁貼上 X 連結，確認條款並提交。每個帳戶限一份作品。'],
  ] : [
    [signedIn ? 'Start with $1' : 'Sign in or sign up', 'New accounts get $1 automatically after verification. Eligible existing accounts can claim it once.'],
    ['Make an original video in Canvas', 'Check each quote. Keep the total generation cost at US$1 or less.'],
    ['Share the original on X', 'Choose “Enter $100 Challenge” on your video. Download it and post it publicly with #ScroChallenge.'],
    ['Submit your post link', 'Paste the X link on the challenge page and accept the rules. One entry per account.'],
  ];
  steps.push(zh ? ['審核通過再送 US$1', '每個帳戶一次，不必得獎。請保持貼文公開。'] : ['Get $1 on approval', 'Keep your post public. One bonus per account, even if you don’t win.']);
  return <section aria-labelledby="trial-steps" className="mt-8">
    <h2 id="trial-steps" className="text-2xl font-bold">{zh ? '參賽時間線' : 'Challenge timeline'}</h2>
    <p className="mt-2 text-sm text-[#c6f24b]">{!event ? (zh ? '投稿日期待公布' : 'Entry dates to be announced') : closed ? (zh ? '投稿已截止' : 'Entries closed') : <>{event.open ? (zh ? '投稿截止' : 'Submit by') : (zh ? '開始投稿' : 'Opens')} · {date} HKT</>}</p>
    <ol className="mt-6">
      {steps.map(([title, detail], i) => <li key={title} className="relative pb-6 pl-14 before:absolute before:inset-y-0 before:left-5 before:w-px before:bg-[#c6f24b]/35 last:before:hidden">
        <span aria-hidden className={`absolute left-0 top-0 grid size-10 place-items-center rounded-full border border-[#c6f24b]/40 font-mono text-sm ${i === 0 ? 'bg-[#c6f24b] text-black' : 'bg-[#141b10] text-[#c6f24b]'}`}>0{i+1}</span>
        <h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-white/70">{detail}</p>
      </li>)}
    </ol>
    <Link className="font-semibold text-[#c6f24b] underline underline-offset-4" href="/challenge" data-landing-cta="rules">{zh ? '查看正式條款及投稿' : 'See rules and entry details'} →</Link>
  </section>;
}
