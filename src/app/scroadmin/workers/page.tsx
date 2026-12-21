import { requireScroAdmin } from '@/service/academy/admin';
import { readCpuHeartbeat, shouldAlertCpu } from '@/service/worker/cpu-health';
import { readTaskSummaries, taskFilter } from '@/service/worker/dashboard-metrics';
import { queueWarnings } from '@/service/worker/queue-metrics';
import { readQueueMetrics } from '@/service/worker/queue-metrics-store';
import { WorkerTaskTable } from './worker-task-table';
import { elapsed, utc } from './time';

export const dynamic = 'force-dynamic';

export default async function WorkersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  // Layout and page can execute concurrently. Authorize before any queue access.
  await requireScroAdmin();
  const status = taskFilter((await searchParams).status);
  const now = new Date();
  const [heartbeat, lanes, tasks] = await Promise.all([
    readCpuHeartbeat(), readQueueMetrics(now), readTaskSummaries(now, status),
  ]);
  const warnings = lanes.flatMap(lane => queueWarnings(lane, now));
  if (shouldAlertCpu({ seenAt: heartbeat }, now)) warnings.unshift('CPU 主機超過 3 分鐘未回報心跳，或尚無紀錄');
  return <main className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="font-display text-3xl font-bold">Worker 佇列</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600">快照 {utc(now)} UTC · CPU 最後心跳 {heartbeat ? `${elapsed(+now - +heartbeat)}前` : '未收到'}</p>
      </div>
      <form><input type="hidden" name="status" value={status} /><button className="min-h-11 rounded-lg bg-[#12141c] px-4 text-sm text-white hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2">重新整理</button></form>
    </div>
    {warnings.length > 0 && <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
      <h2 className="font-semibold">需要檢查</h2><ul className="mt-2 list-inside list-disc text-sm leading-6">{warnings.map(text => <li key={text}>{text}</li>)}</ul>
    </section>}
    <section aria-label="佇列概況" className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
        <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600"><tr>{['佇列', '可執行', '最久等待', '執行中', '重試中', '延後', '暫停', '過期租約', '停滯', '完成 / 1h', '失敗 / 1h', '連續失敗 / 1h'].map(title => <th key={title} scope="col" className="px-4 py-4 font-medium">{title}</th>)}</tr></thead>
        <tbody className="divide-y divide-zinc-100">{lanes.map(lane => <tr key={lane.lane}>
          <th scope="row" className="px-4 py-5">{lane.lane.toUpperCase()}</th>
          {[lane.ready, lane.ready ? elapsed(lane.oldestWait) : '—', lane.running, lane.retrying, lane.delayed, lane.parked, lane.expired, lane.stalled, lane.completed, lane.failed, lane.streak].map((value, i) => <td key={i} className="px-4 py-5">{value}</td>)}
        </tr>)}</tbody>
      </table></div>
      <p className="border-t border-zinc-100 px-5 py-4 text-xs leading-5 text-zinc-600">等待從本次可執行時間起算，不含暫停及延後。重試中可與其他狀態重疊。GPU 活動依任務紀錄推算，並非主機心跳。</p>
    </section>
    <WorkerTaskTable tasks={tasks} status={status} now={now} />
  </main>;
}
