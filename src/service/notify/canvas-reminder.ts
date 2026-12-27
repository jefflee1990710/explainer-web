import { canvasJobsCollection, usersCollection } from '@/dao';
import { isSmtpConfigured, sendMail } from './smtp';
import { unsubscribeUrl } from './unsubscribe-token';

export function reminderFilter(now: Date) {
  const day = 86_400_000;
  return {
    createdAt: { $gt: new Date(+now - 2 * day), $lte: new Date(+now - day) },
    marketingEmailsAllowed: true, 'marketingConsent.consented': true,
    isBlocked: { $ne: true }, canvasReminderClaimedAt: { $exists: false },
    email: { $regex: /^[^\s,;<>@]+@[^\s,;<>@]+$/ },
  };
}

export async function sendCanvasReminders() {
  if (!isSmtpConfigured()) return 0;
  const [users, jobs] = await Promise.all([usersCollection(), canvasJobsCollection()]);
  const now = new Date();
  const filter = reminderFilter(now);
  const candidates = await users.aggregate<{ clerkUserId: string }>([
    { $match: filter }, { $sort: { createdAt: 1 } },
    { $lookup: { from: jobs.collectionName, localField: 'clerkUserId', foreignField: 'clerkUserId',
      pipeline: [{ $match: { status: 'completed' } }, { $limit: 1 }, { $project: { _id: 1 } }], as: 'outputs' } },
    { $match: { 'outputs.0': { $exists: false } } }, { $limit: 10 }, { $project: { clerkUserId: 1 } },
  ]).toArray();
  let sent = 0;
  for (const { clerkUserId } of candidates) {
    // Recheck consent and claim before SMTP; an ambiguous timeout must not trigger duplicate mail.
    const user = await users.findOneAndUpdate({ ...filter, clerkUserId }, { $set: { canvasReminderClaimedAt: now } });
    if (!user || await jobs.findOne({ clerkUserId, status: 'completed' }, { projection: { _id: 1 } })) continue;
    const canvas = 'https://www.scro.io/app/canvas';
    const unsubscribe = unsubscribeUrl(user.clerkUserId, user.email);
    const tip = 'Choose the first video template in Canvas and edit the prompt. Opening a template is free. Review the price before running it.';
    try {
      if (await sendMail({ to: user.email, subject: 'Ready to make your first video in Scro?',
        text: `${tip}\n${canvas}\n\nUnsubscribe: ${unsubscribe}`,
        html: `<p>${tip}</p><p><a href="${canvas}">Open Canvas</a></p><a href="${unsubscribe}">Unsubscribe</a>` })) sent++;
    } catch { console.error('[notify] Canvas reminder delivery failed'); }
  }
  return sent;
}
