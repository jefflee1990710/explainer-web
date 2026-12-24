"use client";

import { useState } from "react";
import type { PlanId } from "@/model/subscription";
import { previewPromotionAction } from "@/presentation/actions/billing";
import { useI18n } from "@/presentation/components/i18n-provider";
import type { PlanDefinition } from "@/service/billing/plans";
import type { PromotionQuote } from "@/service/billing/subscription-promotion";
import { BillingPlanCard } from "./billing-plan-card";

export function SubscriptionPlans({ plans, subscribed, activePlanId }: {
  plans: PlanDefinition[];
  subscribed: boolean;
  activePlanId?: PlanId;
}) {
  const { locale } = useI18n();
  const text = (en: string, tw: string, cn: string) => locale === 'zh-Hant' ? tw : locale === 'zh-Hans' ? cn : en;
  const [code, setCode] = useState('');
  const [quote, setQuote] = useState<PromotionQuote | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const label = text('Promo code', '優惠碼', '优惠码');

  async function apply() {
    if (pending || !code.trim()) return;
    setPending(true);
    setError('');
    try {
      const result = await previewPromotionAction(code.trim());
      setQuote(result);
      if (!result) setError(text('Invalid, expired or ineligible code.', '優惠碼無效、已過期或不適用。', '优惠码无效、已过期或不适用。'));
    } catch {
      setError(text('Unable to verify the code. Try again.', '暫時無法驗證，請重試。', '暂时无法验证，请重试。'));
    } finally {
      setPending(false);
    }
  }

  const term = quote?.duration === 'once'
    ? text('First invoice only', '只限首張帳單', '仅限首张账单')
    : quote?.duration === 'repeating'
      ? text(`First ${quote.months} months`, `首 ${quote.months} 個月`, `前 ${quote.months} 个月`)
      : text('Every renewal', '每次續訂均適用', '每次续订均适用');
  return <>
    {!subscribed && <form className="mt-4 space-y-2" onSubmit={event => { event.preventDefault(); void apply(); }}>
      <label htmlFor="subscription-code" className="text-sm font-semibold">{label}</label>
      <div className="flex max-w-md gap-2">
        <input id="subscription-code" value={code} maxLength={128} autoComplete="off" spellCheck={false}
          disabled={pending} readOnly={!!quote} aria-describedby="promotion-status"
          onChange={e => { setCode(e.target.value); setError(''); }}
          className="min-w-0 flex-1 rounded-xl border border-[var(--studio-line)] bg-[var(--studio-fill)] px-3 text-sm focus:outline-[var(--studio-teal)]" />
        {quote ? <button type="button" className="min-h-11 rounded-xl border border-[var(--studio-line)] px-4 text-sm font-semibold"
          onClick={() => { setCode(''); setQuote(null); }}>{text('Remove', '移除', '移除')}</button>
          : <button type="submit" disabled={pending || !code.trim()} className="min-h-11 rounded-xl bg-lime px-5 text-sm font-semibold text-[#12141c] disabled:opacity-50">
            {pending ? text('Checking…', '驗證中…', '验证中…') : text('Apply', '套用', '应用')}
          </button>}
      </div>
      <p id="promotion-status" role="status" className={error ? 'text-sm text-red-500' : 'text-sm text-muted'}>
        {error || (quote ? `${text('Applied', '已套用', '已应用')} · ${term}` : '')}
      </p>
    </form>}
    <div className="mt-4 grid gap-4 @min-[470px]:grid-cols-2 @min-[960px]:grid-cols-4">
      {plans.map(plan => <BillingPlanCard key={`${plan.id}:${quote?.id ?? ''}`} plan={plan} subscribed={subscribed}
        current={activePlanId === plan.id} quote={subscribed ? null : quote} pending={pending} />)}
    </div>
  </>;
}
