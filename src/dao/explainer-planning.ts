import { getDb } from '@/dao/mongo';

type PlanningWindow = { _id: string; attempts: number; expiresAt: Date };
let indexed = false;

async function reserve(key: string, windowMs: number, limit: number, now: number) {
  const windows = (await getDb()).collection<PlanningWindow>('canvas_explainer_plan_windows');
  if (!indexed) {
    await windows.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    indexed = true;
  }
  const counter = await windows.findOneAndUpdate(
    { _id: `${key}:${Math.floor(now / windowMs)}` },
    { $inc: { attempts: 1 }, $setOnInsert: { expiresAt: new Date(now + 2 * windowMs) } },
    { upsert: true, returnDocument: 'after' },
  );
  return counter !== null && counter.attempts <= limit;
}

// Bound Scro-paid planning across tabs and server instances, not downstream jobs.
export async function reserveExplainerPlan(userId: string, now = Date.now()) {
  return reserve(userId, 60_000, 4, now);
}

// 8-bit plans are larger, so they also have a daily cap.
const PIXEL_PLANS_PER_DAY = 30;
export async function reservePixelPlan(userId: string, now = Date.now()) {
  return await reserveExplainerPlan(userId, now) && reserve(`pixel-day:${userId}`, 86_400_000, PIXEL_PLANS_PER_DAY, now);
}
