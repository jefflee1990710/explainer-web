import Link from 'next/link';
import type { TaskFilter, TaskSummary } from '@/service/worker/dashboard-metrics';
import { elapsed, utc } from './time';

const labels = { all: '全部', pending: '等待中', in_progress: '執行中', completed: '已完成', failed: '失敗' };

// Only sanitized task summaries reach the table, never raw provider responses.
export function WorkerTaskTable({ tasks, status, now }: { tasks: TaskSummary[]; status: TaskFilter; now: Date }) {
  return <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div><h2 className="text-lg font-semibold">任務明細</h2><p className="mt-1 text-xs text-zinc-600">{status === 'pending' ? '依下次可執行時間排列' : '依建立時間由新到舊'}，最多 100 筆 · UTC</p></div>
      <nav aria-label="依任務狀態篩選" className="flex flex-wrap gap-1">{Object.entries(labels).map(([key, label]) =>
        <Link key={key} prefetch={false} href={`/scroadmin/workers?status=${key}`} aria-current={key === status ? 'page' : undefined}
          className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm focus-visible:outline-2 ${key === status ? 'bg-[#12141c] text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}>{label}</Link>)}</nav>
    </div>
    <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
      <thead className="border-y border-zinc-200 bg-zinc-50 text-zinc-600"><tr>{['任務 / 編號', '狀態', '建立時間', '本次等待', '執行時間', '重試 / 上限', 'Canvas 退款', '最近錯誤分類'].map(title => <th key={title} scope="col" className="px-5 py-4 font-medium">{title}</th>)}</tr></thead>
      <tbody className="divide-y divide-zinc-100">{tasks.map(task => <tr key={task.id}>
        <th scope="row" className="px-5 py-4 font-medium">{task.lane.toUpperCase()} · {task.kind}<code className="mt-1 block text-xs text-zinc-500">{task.id}</code></th>
        <td className="px-5 py-4"><span className={task.expired || task.stalled || task.status === 'failed' ? 'font-semibold text-red-700' : 'font-medium'}>
          {task.parked ? '暫停' : task.delayed ? '延後' : task.expired ? '租約過期' : task.stalled ? '心跳停滯' : labels[task.status]}
        </span>
          {task.delayed && <span className="block text-xs text-zinc-600">{elapsed(+task.nextAttemptAt - +now)}後可執行</span>}
          {task.status === 'in_progress' && <span className="block text-xs text-zinc-600">{task.progress ?? 0}% · 心跳 {task.heartbeatAt ? `${elapsed(+now - +task.heartbeatAt)}前` : '未知'}</span>}
        </td>
        <td className="px-5 py-4">{utc(task.createdAt)}</td>
        <td className="px-5 py-4">{task.wait === null ? '—' : elapsed(task.wait)}</td>
        <td className="px-5 py-4">{task.startedAt && (task.completedAt || task.status === 'in_progress') ? elapsed(+(task.completedAt ?? now) - +task.startedAt) : '—'}</td>
        <td className="px-5 py-4">{task.retries} / {Math.max(0, task.maxAttempts - 1)}</td>
        <td className="px-5 py-4">{task.refund}</td><td className="px-5 py-4">{task.error ?? '—'}</td>
      </tr>)}{!tasks.length && <tr><td colSpan={8} className="px-5 py-12 text-center text-zinc-500">目前沒有符合條件的任務</td></tr>}</tbody>
    </table></div>
    <p className="border-t border-zinc-100 px-5 py-4 text-xs leading-5 text-zinc-600">只比對 Canvas Node 與 FFmpeg 工作。只有對應退款收據才能核實退款，舊版退款標記無法證明已入帳。</p>
  </section>;
}
