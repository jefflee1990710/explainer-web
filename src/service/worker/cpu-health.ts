import { getDb } from '@/dao/mongo';
import { OPERATOR_NOTIFY_EMAIL } from '@/service/notify/operator-notice';
import { sendMail } from '@/service/notify/smtp';

type Pulse = { seenAt?: Date; notifiedAt?: Date };
const pulses = async () => (await getDb()).collection<Pulse & { _id: string }>('worker_heartbeats');
const cpu = { _id: 'cpu' };

export async function recordCpuHeartbeat() {
  await (await pulses()).updateOne(cpu, { $currentDate: { seenAt: true }, $unset: { notifiedAt: '' } }, { upsert: true });
}

export function shouldAlertCpu(pulse: Pulse | null, now: Date) {
  return (!pulse?.seenAt || +now - +pulse.seenAt >= 180_000) &&
    (!pulse?.notifiedAt || +now - +pulse.notifiedAt >= 3_600_000);
}

// The web cron stays available when the entire worker host is offline.
export async function checkCpuHeartbeat() {
  const col = await pulses();
  const pulse = await col.findOne(cpu);
  const now = new Date();
  if (!shouldAlertCpu(pulse, now)) return;
  const claim = await col.updateOne({ ...cpu, seenAt: pulse?.seenAt ?? { $exists: false },
    notifiedAt: pulse?.notifiedAt ?? { $exists: false } }, { $set: { notifiedAt: now } }, { upsert: !pulse });
  if (!claim.modifiedCount && !claim.upsertedCount) return;
  const text = `Scro CPU Worker 心跳中斷，請檢查 EC2 scro-sequence 服務及 MongoDB。最後心跳：${pulse?.seenAt?.toISOString() ?? '未收到'}。`;
  try {
    if (!await sendMail({ to: OPERATOR_NOTIFY_EMAIL, subject: 'Scro CPU Worker 離線警報', text, html: `<p>${text}</p>` })) {
      throw new Error('Worker alert SMTP unavailable');
    }
  } catch (error) {
    await col.updateOne({ ...cpu, notifiedAt: now }, { $unset: { notifiedAt: '' } });
    throw error;
  }
}
