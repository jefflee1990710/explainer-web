import { getDb } from '@/dao/mongo';

type PlanningWindow = { _id: string; attempts: number; expiresAt: Date };
let indexed = false;

// Bound Scro-paid planning across tabs and server instances, not downstream jobs.
export async function reserveExplainerPlan(userId: string, now = Date.now()) {
  const windows = (await getDb()).collection<PlanningWindow>('canvas_explainer_plan_windows');
  if (!indexed) {
    await windows.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    indexed = true;
  }
  const windowMs = 60_000;
  const counter = await windows.findOneAndUpdate(
    { _id: `${userId}:${Math.floor(now / windowMs)}` },
    { $inc: { attempts: 1 }, $setOnInsert: { expiresAt: new Date(now + 2 * windowMs) } },
    { upsert: true, returnDocument: 'after' },
  );
  return counter !== null && counter.attempts <= 4;
}
