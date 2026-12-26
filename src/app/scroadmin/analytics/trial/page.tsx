import { trialGoals } from '@/service/analytics/trial-goals';
import { trialReport } from '@/service/analytics/trial-report';

export const dynamic = 'force-dynamic';
const date = new Intl.DateTimeFormat('zh-HK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hong_Kong' });

export default async function TrialReviewPage() {
  const report = await trialReport();
  if (!report) return null;
  const { window, counts } = report;
  return <main className="space-y-6 text-zinc-900">
    <h1 className="text-3xl font-bold">US$1 免費試用 · 30 日成效</h1>
    <p>{window ? `${date.format(window.start)} 至 ${date.format(window.end)}（香港時間）` : '尚未設定有效的 TRIAL_START_AT，目標已保存。'}</p>
    {counts && <p>新帳戶 {counts.total} · 領取 {counts.grants} 人（面值 US${counts.grants}） · {counts.total < 100 ? '未滿 100 人，暫不調整額度' : '已達 100 人，可檢視額度'}</p>}
    {counts && <p>點選 Assistant 建議提示詞：{counts.starters} 人 · 點擊 Run（含受阻）：{counts.runs} 人</p>}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {trialGoals.map(([key, label, baseline, goal]) => {
        const rate = counts?.total ? counts[key] * 100 / counts.total : null;
        return <section key={key} className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5">
          <h2 className="font-semibold">{label}</h2>
          <p className="text-2xl font-bold">{rate === null ? '—' : `${rate.toFixed(1)}% (${counts?.[key]}/${counts?.total})`}</p>
          <p className="text-sm text-zinc-600">基準 {baseline === null ? '未量度' : `${baseline}%`} · 目標 {key === 'paid' ? '3–5' : goal}%</p>
          {rate !== null && <p>{window?.finished ? (rate >= goal ? '達標' : '未達標') : '觀察中'}</p>}
        </section>;
      })}
    </div>
    <p className="text-sm leading-6 text-zinc-600">基準：2026/12/21 至 12/27 00:37 的 10 個新帳戶。以啟用後首 30 日內註冊的全部帳戶為分母，僅計期內活動，每人每項一次。實付以正額付款紀錄計，3% 達標、5% 為進階目標。事件漏報、刪除紀錄或期後修改可能影響回查；領取面值並非供應商成本。</p>
  </main>;
}
