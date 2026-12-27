import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireScroAdmin } from '@/service/academy/admin';
import { getAuthSession } from '@/service/auth';
import { approveEntry, pendingEntries, reviewPost } from '@/service/challenge/approval';

export const dynamic = 'force-dynamic';
const path = '/scroadmin/challenge';
const messages = new Map([
  ['approved', 'Approved and credited US$1.'],
  ['not-pending', 'Entry is no longer pending. No additional credit issued.'],
  ['unavailable', 'Account missing or blocked. No approval or credit issued.'],
  ['invalid', 'Invalid entry. No approval or credit issued.'],
]);

async function requireReviewer() {
  const admin = await requireScroAdmin();
  if (!(await getAuthSession())?.email_verified || admin.isBlocked) redirect('/');
  return admin;
}

async function approve(form: FormData) {
  'use server';
  // A direct action request must pass the same checks as the review page.
  const reviewer = await requireReviewer();
  const uid = form.get('uid');
  if (typeof uid !== 'string' || !uid || uid.length > 128) redirect(`${path}?result=invalid`);
  const result = await approveEntry(uid, reviewer.clerkUserId);
  redirect(`${path}?result=${result}`);
}

export default async function ChallengeReview({ searchParams }: {
  searchParams: Promise<{ page?: string; result?: string }>;
}) {
  await requireReviewer();
  const params = await searchParams;
  const page = params.page && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const message = messages.get(params.result ?? '');
  const { rows, more } = await pendingEntries(page);
  return <main className="space-y-6">
    <h1 className="font-display text-3xl font-bold">Challenge review</h1>
    <p className="text-sm text-zinc-600">Check the public X post against the original video and verify the US$1 generation budget, including separate runs. Approval publishes the entry and grants US$1 once per account.</p>
    {message && <p role="status">{message}</p>}
    {!rows.length && <p>No pending entries on this page.</p>}
    {rows.map(entry => {
      const post = reviewPost(entry);
      return <article key={entry._id} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 sm:grid-cols-2">
        {post ? <video controls playsInline preload="none" src={entry.videoUrl} className="aspect-video w-full rounded-xl bg-black" /> : <p>Invalid submission data</p>}
        <div className="space-y-3 break-all text-sm">
          <h2 className="font-semibold">Account: {entry._id}</h2>
          <p>{entry.createdAt.toISOString()} · {entry.modelId} · Run US${entry.runUsd}</p>
          {post && <>
            <a className="underline" href={post} target="_blank" rel="noopener noreferrer ugc">View X post</a>
            <form action={approve}>
              <input type="hidden" name="uid" value={entry._id} />
              <button className="min-h-11 rounded-lg bg-[#12141c] px-4 text-white hover:bg-zinc-800">Approve &amp; grant US$1</button>
            </form>
          </>}
        </div>
      </article>;
    })}
    <nav className="flex gap-4 text-sm underline">
      {page > 1 && <Link href={`${path}?page=${page - 1}`}>Previous</Link>}
      {more && <Link href={`${path}?page=${page + 1}`}>Next</Link>}
    </nav>
  </main>;
}
