import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAppUser } from '@/service/auth';
import { campaign, submitEntry, selectedVideo } from '@/service/challenge/entries';
import { ShareVideo } from './share-video';
import { CanvasDownloadButton } from '@/app/app/canvas/canvas-download-button';

async function enter(form: FormData) {
  'use server';
  const user = await requireAppUser();
  const link = form.get('post');
  if (!campaign()?.open || user.isBlocked) redirect('/challenge');
  if (typeof link !== 'string' || link.length > 512 || form.get('consent') !== 'on') redirect('/challenge?result=invalid#entry');
  const job = form.get('job');
  if (typeof job !== 'string' || !/^[a-f\d]{24}$/i.test(job)) redirect('/challenge#entry');
  const result = await submitEntry(user.clerkUserId, link, job);
  redirect(`/challenge?job=${job}&result=${result}#entry`);
}

export async function EntryForm({ zh, result, job }: { zh: boolean; result?: string; job?: string }) {
  const user = await requireAppUser();
  const video = await selectedVideo(user.clerkUserId, job);
  if (!video) return <p id="entry" className="mt-8">{zh ? '請在 Canvas 本人於活動期間生成的影片上按「參加 $100 挑戰」。只接受已完成、未退款、同次執行費用不超過 US$1 的合資格作品。' : 'Choose Enter $100 Challenge on your own eligible Canvas video generated during the contest. The run must be complete, not refunded and cost at most US$1.'} <Link href="/app/canvas" className="underline">Canvas</Link></p>;
  return <form id="entry" action={enter} className="mt-8 grid max-w-xl gap-4">
    <input type="hidden" name="job" value={video.jobId} />
    <video controls playsInline preload="metadata" src={video.videoUrl} className="max-h-96 w-full rounded-xl bg-black" />
    <p>{video.modelId} · {video.generatedAt}<br/>{zh ? '影片費用' : 'Video'} US${video.chargedUsd} · {zh ? '同次執行合計' : 'Run total'} US${video.runUsd}</p>
    <CanvasDownloadButton kind="video" title="ScroChallenge" project="Scro" url={video.videoUrl} className="underline">{zh ? '下載原片' : 'Download original'}</CanvasDownloadButton>
    <ShareVideo zh={zh} />
    <label>{zh ? '公開 X 貼文連結' : 'Public X post URL'}
      <input required name="post" type="url" maxLength={512} placeholder="https://x.com/username/status/…" className="mt-2 w-full rounded-lg border border-white/20 bg-black p-3" />
    </label>
    <label><input type="checkbox" required name="consent" /> {zh ? '我同意比賽條款，確認作品為本人原創、生成費不超過 US$1，貼文影片與上方原片一致，並同意公開展示原片及貼文連結。' : 'I agree to the rules, created this original entry for at most US$1 in generation costs, posted the same video and consent to public display of the original video and post link.'}</label>
    <p className="text-sm text-white/75">{zh ? '提交時不會發放額度。作品通過人工審核後，每個帳戶可額外獲得一次 US$1 永久額度，創作預算上限仍為 US$1。' : 'Submission alone earns no credits. After manual approval, you get an extra US$1 in permanent credits once per account. The US$1 creation budget is unchanged.'}</p>
    <button className="rounded-full bg-[#c6f24b] p-3 font-bold text-black">{zh ? '提交作品' : 'Submit entry'}</button>
    {result && <p role="status">{result === 'received' ? (zh ? '已收到，待審核。' : 'Received for review.') : result === 'duplicate' ? (zh ? '帳戶或貼文已參賽。' : 'Account or post already entered.') : (zh ? '請檢查連結及參賽資格。' : 'Check your link and eligibility.')}</p>}
  </form>;
}
