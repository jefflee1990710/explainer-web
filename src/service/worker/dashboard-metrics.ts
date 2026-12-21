import { ObjectId } from 'mongodb';
import { getDb } from '@/dao/mongo';
import { workerTasksCollection } from '@/dao/worker-tasks';
import type { CanvasJob } from '@/model/canvas';
import { WORKER_TASK_KINDS, WORKER_TASK_STATUSES, type WorkerTask, type WorkerTaskStatus } from '@/model/worker-task';
import { roundUsd4 } from '@/service/billing/usd';
import { taskTiming } from './queue-metrics';
import { dashboardProjection } from './queue-metrics-store';

type Billing = Pick<CanvasJob, '_id' | 'status' | 'chargedUsd' | 'refundedAt'> & { refundPendingAt?: Date; refundSkipped?: boolean };
type Receipt = { _id: ObjectId; refundedUsd: number };

// Never render provider errors, request parameters, remote URLs or worker identifiers.
export function failureCategory(error?: string) {
  if (!error) return null;
  if (/timeout|timed out|逾時|超時/i.test(error)) return '執行逾時';
  if (/rate limit|\b429\b/i.test(error)) return '請求頻率受限';
  if (/expired lease|lease expired|lost lease/i.test(error)) return '租約失效';
  if (/ffmpeg/i.test(error)) return '媒體處理失敗';
  if (/network|fetch failed|ECONN/i.test(error)) return '連線失敗';
  return '其他錯誤';
}

export function refundLabel(job?: Billing, receipt?: Receipt) {
  if (!job) return '無對應紀錄';
  if (receipt && receipt._id.equals(job._id)) {
    if (receipt.refundedUsd === 0) return '已結算（$0）';
    return receipt.refundedUsd > 0 && receipt.refundedUsd === roundUsd4(job.chargedUsd) ? '已退款（已核實）' : '金額待核對';
  }
  if (job.refundedAt) return '退款標記（未核實）';
  if (job.refundSkipped) return '略過退款';
  if (job.refundPendingAt) return '待退款';
  if (job.chargedUsd === 0) return '未扣款';
  return job.status === 'failed' ? '待核對' : '無退款標記';
}

function canvasId(task: WorkerTask) {
  return (task.kind === 'canvas_node' || task.kind === 'canvas_ffmpeg') && ObjectId.isValid(task.targetId)
    ? task.targetId : null;
}

export function summarizeTask(task: WorkerTask, now: Date, job?: Billing, receipt?: Receipt) {
  const timing = taskTiming(task, now);
  return {
    id: task._id.toHexString(), kind: WORKER_TASK_KINDS.includes(task.kind) ? task.kind : 'unknown',
    lane: task.lane, status: task.status, attempts: task.attempts, maxAttempts: task.maxAttempts,
    progress: task.progress, createdAt: task.createdAt, heartbeatAt: task.heartbeatAt,
    nextAttemptAt: task.nextAttemptAt, completedAt: task.completedAt, startedAt: task.startedAt, ...timing,
    error: failureCategory(task.error ?? (task.status === 'failed' ? 'unknown' : undefined)),
    refund: canvasId(task) ? refundLabel(job, receipt) : '—',
  };
}
export type TaskSummary = ReturnType<typeof summarizeTask>;
export type TaskFilter = WorkerTaskStatus | 'all';
export function taskFilter(value: unknown): TaskFilter {
  return WORKER_TASK_STATUSES.find(status => status === value) ?? 'all';
}

export async function readTaskSummaries(now: Date, status: TaskFilter) {
  const col = await workerTasksCollection();
  const tasks = await col.find<WorkerTask>({ lane: { $in: ['cpu', 'gpu'] },
    status: status === 'all' ? { $in: [...WORKER_TASK_STATUSES] } : status },
  { projection: dashboardProjection, maxTimeMS: 5000 }).sort(status === 'pending' ? { nextAttemptAt: 1, _id: 1 } : { _id: -1 }).limit(100).toArray();
  const ids = tasks.map(canvasId).filter(id => id !== null).map(id => new ObjectId(id));
  if (!ids.length) return tasks.map(task => summarizeTask(task, now));
  // Join only the visible Canvas jobs, using the job ID as the durable receipt ID.
  const db = await getDb();
  const filter = { _id: { $in: ids } };
  const [jobs, receipts] = await Promise.all([
    db.collection<Billing>('canvas_jobs').find(filter, { projection: { status: 1, chargedUsd: 1, refundedAt: 1, refundPendingAt: 1, refundSkipped: 1 } }).toArray(),
    db.collection<Receipt>('canvas_refund_events').find(filter, { projection: { refundedUsd: 1 } }).toArray(),
  ]);
  const billing = new Map(jobs.map(job => [job._id.toHexString(), job]));
  const events = new Map(receipts.map(event => [event._id.toHexString(), event]));
  return tasks.map(task => summarizeTask(task, now, billing.get(task.targetId), events.get(task.targetId)));
}
