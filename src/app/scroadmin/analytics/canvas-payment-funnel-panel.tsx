import { SURVEY_REASONS, type SurveyReason } from '@/model/canvas-payment';
import { canvasPaymentFunnel } from '@/service/analytics/canvas-payment-funnel';

const reasonLabels: Record<SurveyReason, string> = {
  free_only: '只想免費使用', price: '價格', quality: '品質', confusing: '操作不清楚',
  missing_feature: '缺少功能', alternative: '改用其他工具', later: '稍後再決定', other: '其他', skip: '略過',
};

// Keep overlapping checkout signals separate from verified settlement.
export async function CanvasPaymentFunnelPanel() {
  const { stages, unresolved, beforeCheckout, afterClick, afterOpen, averageShortfall, reasons, noAnswer, workflowBlocked, runBlocked } = await canvasPaymentFunnel();
  const metrics = [
    ['查看儲值', stages.canvas_topup_viewed], ['關閉儲值提示', stages.canvas_topup_dismissed],
    ['點擊結帳', stages.canvas_checkout_clicked], ['開啟結帳頁', stages.canvas_checkout_opened],
    ['取消結帳', stages.canvas_checkout_cancelled], ['關閉結帳頁', stages.canvas_checkout_closed],
    ['結帳失敗', stages.canvas_checkout_failed], ['彈窗被封鎖', stages.canvas_popup_blocked],
    ['付款待確認', stages.canvas_payment_pending], ['餘額增加（未驗證）', stages.canvas_credit_received],
    ['結帳逾期', stages.canvas_checkout_expired], ['付款已驗證', stages.canvas_checkout_paid],
    ['尚未確認付款', unresolved], ['顯示問卷', stages.canvas_survey_offered], ['提交問卷', stages.canvas_survey_answered],
    ['平均差額', averageShortfall === null ? '—' : `US$${averageShortfall.toFixed(2)}`],
  ] as const;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5">
      <h2 className="font-display text-lg font-bold text-[#12141c]">Canvas 儲值漏斗 · 近 30 日</h2>
      <p className="mt-1 text-sm text-zinc-600">以登入後查看儲值的嘗試為準。各階段獨立計算，同一帳戶的同一次嘗試只計一次。平均差額取首次查看時的紀錄。</p>
      <p className="my-3 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800">
        未確認付款的 {unresolved} 次嘗試，按最遠紀錄分組：未點結帳 {beforeCheckout} 次 · 已點但未開啟 {afterClick} 次 · 已開啟結帳頁 {afterOpen} 次。包括仍在付款中的嘗試。
      </p>
      <dl className="mt-4 grid gap-x-6 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2 border-t border-zinc-100 py-2">
            <dt className="text-zinc-600">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-3 text-sm font-semibold">尚未確認付款的原因（排除已驗證付款）</h3>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-zinc-600">
        {SURVEY_REASONS.map(reason => (
          <div key={reason} className="flex gap-2"><dt>{reasonLabels[reason]}</dt><dd className="font-semibold tabular-nums">{reasons[reason]}</dd></div>
        ))}
        <div className="flex gap-2"><dt>已顯示但未作答</dt><dd className="font-semibold tabular-nums">{noAnswer}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-zinc-600">同期餘額不足事件（不計入漏斗）：工作流程 {workflowBlocked} 次 · 單次執行 {runBlocked} 次</p>
    </section>
  );
}
