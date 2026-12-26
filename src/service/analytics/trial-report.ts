import { getDb } from '@/dao/mongo';
import { getAuthSession } from '@/service/auth';
import { isScroAdminEmail } from '@/service/academy/admin';
import { trialWindow } from './trial-goals';

type RecordWithUser = { clerkUserId: string; createdAt: Date };

export async function trialReport() {
  const session = await getAuthSession();
  if (!session?.email || !isScroAdminEmail(session.email)) return null;
  const now = new Date();
  const window = trialWindow(process.env.TRIAL_START_AT, now);
  if (!window?.active) return { window, counts: null };
  const db = await getDb();
  const createdAt = { $gte: window.start, $lt: window.finished ? window.end : now };
  const ids = await db.collection<RecordWithUser>('users').distinct('clerkUserId', { createdAt });
  // Count accounts, not clicks. Only return totals to the admin view.
  const unique = (collection: string, extra: Record<string, unknown> = {}) =>
    db.collection<RecordWithUser>(collection).distinct('clerkUserId', { createdAt, clerkUserId: { $in: ids }, ...extra });
  const [projects, nodes, assistant, generation, checkout, paid, grants, canvasEvents, nodeEvents] = await Promise.all([
    unique('canvas_projects'), unique('canvas_projects', { 'nodes.0': { $exists: true }, updatedAt: { $lt: createdAt.$lt } }),
    unique('canvas_agent_messages', { role: 'user' }), unique('canvas_jobs', { status: 'completed', updatedAt: { $lt: createdAt.$lt } }),
    unique('ux_events', { event: { $in: ['begin_checkout', 'checkout_started'] } }),
    unique('creditLots', { amountPaidCents: { $gt: 0 } }), unique('trial_grants'),
    unique('ux_events', { event: 'canvas_created' }), unique('ux_events', { event: 'node_added' }),
  ]);
  const [starters, runs] = await Promise.all(['assistant_starter_clicked', 'run_clicked'].map(event => unique('ux_events', { event })));
  return { window, counts: { starters: starters.length, runs: runs.length, total: ids.length, grants: grants.length,
    canvas: new Set([...projects, ...canvasEvents]).size, node: new Set([...nodes, ...nodeEvents]).size,
    assistant: assistant.length, generation: generation.length, checkout: checkout.length, paid: paid.length } };
}
