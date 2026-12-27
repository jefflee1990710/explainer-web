import { canvasFunnel } from '@/service/analytics/canvas-funnel';

// Keep the historical any-job counter separate from individual output milestones.
export async function CanvasFunnelPanel() {
  const rows = await canvasFunnel();
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5">
      <h2 className="font-display text-lg font-bold text-[#12141c]">Canvas 工作流程與首次產出</h2>
      <p className="mt-1 text-sm text-zinc-600">自各事件啟用起累計。Sequence 不計為影片生成；下載指交給瀏覽器儲存。儲值只計餘額不足後首次付費入帳。</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-right text-sm tabular-nums">
          <thead><tr><th className="text-left">事件</th><th>不重複帳戶</th><th>次數</th></tr></thead>
          <tbody>{rows.map(({ event, users, events }) => (
            <tr key={event} className="border-t border-zinc-100">
              <th className="py-2 text-left font-normal"><code>{event}</code>{event === 'first_generation_completed' && '（舊版：任意任務完成）'}</th>
              <td>{users}</td><td>{events}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
