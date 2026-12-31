import { getDb } from '@/dao/mongo';
import { gpuFeaturesClosed } from '@/service/comfy/gpu-features';
import { queueWarnings, healthWindow, stallAfter } from './queue-metrics';
import { readQueueMetrics } from './queue-metrics-store';
import { OPERATOR_NOTIFY_EMAIL } from '@/service/notify/operator-notice';
import { sendMail } from '@/service/notify/smtp';

type Pulse = { seenAt?: Date; notifiedAt?: Date };
const pulses = async () => (await getDb()).collection<Pulse & { _id: string }>('worker_heartbeats');
const cpu = { _id: 'cpu' };

export async function recordCpuHeartbeat() {
  await (await pulses()).updateOne(cpu, { $currentDate: { seenAt: true }, $unset: { notifiedAt: '' } }, { upsert: true });
}

export function shouldAlertCpu(pulse: Pulse | null, now: Date) {
  return (!pulse?.seenAt || +now - +pulse.seenAt >= stallAfter) && canNotify(pulse, now);
}

export function canNotify(pulse: Pulse | null, now: Date) {
  return !pulse?.notifiedAt || +now - +pulse.notifiedAt >= healthWindow;
}

export async function readCpuHeartbeat() {
  return (await (await pulses()).findOne(cpu))?.seenAt;
}

// A separate queue claim survives normal CPU heartbeats and transient recoveries.
export async function notifyOnce(col: Awaited<ReturnType<typeof pulses>>, id: 'cpu' | 'queue', now: Date,
  message: (pulse: Pulse | null) => string, mail = sendMail) {
  const pulse = await col.findOne({ _id: id });
  if (id === 'cpu' ? !shouldAlertCpu(pulse, now) : !canNotify(pulse, now)) return;
  const claim = await col.updateOne({ _id: id, seenAt: pulse?.seenAt ?? { $exists: false },
    notifiedAt: pulse?.notifiedAt ?? { $exists: false } }, { $set: { notifiedAt: now } }, { upsert: !pulse })
    .catch(error => {
      // Concurrent cron calls may both have observed an absent document.
      if (error?.code !== 11000) throw error;
      return null;
    });
  if (!claim || (!claim.modifiedCount && !claim.upsertedCount)) return;
  const subject = id === 'cpu' ? 'Scro CPU Worker 離線警報' : 'Scro Worker 佇列警報';
  try {
    const text = message(pulse);
    if (!await mail({ to: OPERATOR_NOTIFY_EMAIL, subject, text, html: `<p>${text}</p>` })) {
      throw new Error('Worker alert SMTP unavailable');
    }
  } catch (error) {
    await col.updateOne({ _id: id, notifiedAt: now }, { $unset: { notifiedAt: '' } });
    throw error;
  }
}

// Run independently: a slow metrics query must not suppress the host outage alert.
export async function checkCpuHeartbeat() {
  const col = await pulses();
  const now = new Date();
  const results = await Promise.allSettled([
    notifyOnce(col, 'cpu', now, pulse => `Scro CPU Worker 心跳中斷，請檢查 EC2 scro-sequence 服務及 MongoDB。最後心跳：${pulse?.seenAt?.toISOString() ?? '未收到'}。`),
    readQueueMetrics(now).then(lanes => {
      const alerts = lanes.flatMap(lane => queueWarnings(lane, now, { gpuClosed: gpuFeaturesClosed() }));
      if (alerts.length) return notifyOnce(col, 'queue', now, () => `${alerts.join('；')}。請查看 /scroadmin/workers。`);
    }),
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
