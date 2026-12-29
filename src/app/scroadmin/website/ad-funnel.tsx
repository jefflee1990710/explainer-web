'use client';

import { useState } from 'react';
import type { AdClick } from '@/service/analytics/ad-funnel';

const dimensions = { campaign: '廣告', device: '裝置', browser: '瀏覽器', period: '落地頁改版', landing: '入口' };
const steps = [['landing_visible', '前景顯示'], ['signup_form_visible', 'Google 註冊或輸入欄可見'], ['started', '開始輸入或按 Google'], ['auth_submit_attempt', '嘗試提交'], ['sign_up', '完成註冊'], ['email_verified', '已驗證'], ['trial_credit_granted', '已發放試用金']];
const signals = {
  repeat_click_id: '同一點擊 ID 再次載入', auth_form_engaged: '聚焦或編輯欄位', legal_accept_error: '未接受條款', auth_page_loaded: '載入註冊表', landing_active_3s: '前景 3 秒', landing_active_10s: '前景 10 秒', landing_active_30s: '前景 30 秒',
  scroll_25: '捲動 25%', scroll_50: '捲動 50%', scroll_75: '捲動 75%', scroll_100: '捲動 100%',
  demo_video_play: '播放示範', demo_video_complete: '播放完畢', start_now_click: '立即開始', challenge_rules_click: '查看規則', signup_cta_click: '按註冊 CTA',
  google_button_click: '按 Google', email_input_started: '輸入電郵', password_input_started: '輸入密碼', terms_checked: '勾選條款',
  signup_validation_failed: '表單驗證失敗', auth_submit_attempt: '嘗試提交', auth_google_cancelled: '取消 Google', auth_failed: '認證失敗', auth_session_failed: '建立工作階段失敗',
  signup_abandoned: '開始後 30 分鐘無活動且未完成', landing_exit: '收到離頁訊號', landing_lcp: '取得 LCP', slow_lcp: 'LCP > 2.5 秒', landing_js_error: 'JS 錯誤',
};

export function AdFunnel({ clicks }: { clicks: AdClick[] }) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [spend, setSpend] = useState('');
  const keys = Object.keys(dimensions) as (keyof typeof dimensions)[];
  const rows = clicks.filter(row => keys.every(key => !filters[key] || filters[key] === row[key]));
  const count = (event: string) => rows.filter(row => row.events.includes(event)).length;
  const registrations = count('sign_up');
  // Only compare adjacent steps for clicks that completed the entire preceding path.
  let previous = rows;
  const funnel = [];
  for (const [event, label] of steps) {
    const next = previous.filter(row => row.events.includes(event));
    const loss = previous.length && event !== 'landing_visible' ? `${((1 - next.length / previous.length) * 100).toFixed(1)}%` : '—';
    funnel.push({ event, label, loss, n: next.length });
    previous = next;
  }
  return <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 text-sm">
    <h2 className="font-display text-xl font-bold">X 廣告註冊轉換 · 近 7 日</h2>
    <p className="text-zinc-600">按挑戰廣告的 twclid 去重，非獨立人數。以香港時間 12 月 27 日 23:11 更換廣告為界。新追蹤上線前未記錄可見性及輸入，缺少事件不代表沒有行動。</p>
    <div className="flex flex-wrap gap-3">{keys.map(key => <label key={key}>{dimensions[key]}
      <select className="ml-2 rounded-lg border border-zinc-200 p-2" value={filters[key] || ''} onChange={e => { setFilters({ ...filters, [key]: e.target.value }); setSpend(''); }}>
        <option value="">全部</option>{[...new Set(clicks.map(row => row[key]))].sort().map(value => <option key={value}>{value}</option>)}
      </select></label>)}</div>
    <p>站內點擊 <strong>{rows.length}</strong> · 註冊 <strong>{registrations}</strong> · 註冊率 {rows.length ? `${(100 * registrations / rows.length).toFixed(2)}%` : '—'}</p>
    <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">步驟</th><th>有紀錄</th><th>逐步完成</th><th>上一步流失</th></tr></thead>
      <tbody>{funnel.map(({ event, label, n, loss }) => <tr className="border-t border-zinc-100" key={event}><td className="py-2 text-left">{label}</td><td>{count(event)}</td><td>{n}</td><td>{loss}</td></tr>)}</tbody>
    </table>
    <details><summary className="cursor-pointer font-semibold">停留、互動及錯誤</summary><dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(signals).map(([event, label]) => <div key={event} className="flex justify-between rounded-lg bg-zinc-50 p-2"><dt>{label}</dt><dd>{count(event)}</dd></div>)}</dl></details>
    <label>相同期間及篩選條件的 X 花費（US$，手動輸入）<input className="mx-2 w-28 rounded-lg border border-zinc-200 p-2" type="number" min="0" step="any" value={spend} onChange={e => setSpend(e.target.value)} /></label>
    <span>每次註冊成本：{spend && +spend >= 0 && registrations ? `US$${(+spend / registrations).toFixed(2)}` : '—'}</span>
  </section>;
}
