'use client';

import { useState } from 'react';
import { saveAffiliatePlanAction } from '@/presentation/actions/affiliate-admin';
import type { AffiliateAdminData } from './affiliate-admin';
import { fieldClass, buttonClass } from './affiliate-admin-format';
import { AFFILIATE_PLAN_MAX_RATES_BPS } from '@/model/affiliate-plan';

export function AffiliatePlanEditor({ plans, onComplete }: { plans: AffiliateAdminData['plans']; onComplete: (message: string) => void }) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [rates, setRates] = useState(['4', '0.75', '0.25']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function select(value: string) {
    setId(value); setError('');
    const plan = plans.find(item => item.id === value);
    setName(plan?.name || ''); setRates(plan ? plan.ratesBps.map(rate => String(rate / 100)) : ['4', '0.75', '0.25']);
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await saveAffiliatePlanAction({ ...(id ? { id } : {}), name, ratesBps: rates.map(rate => Math.round(Number(rate) * 100)) as [number, number, number] });
      if (!result.ok) setError(result.error); else { select(''); onComplete('Commission plan saved. Historical earnings are unchanged.'); }
    } catch { setError('Could not save this plan. Refresh and try again.'); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">Affiliate plans</h2><p className="mt-2 text-xs leading-5 text-zinc-500">Each recipient earns their own plan’s rate at their original referral level. Levels never shift when an affiliate is disabled.</p>
    <div className="mt-5 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-zinc-600"><tr>
          {['Plan', 'Version', 'Level 1', 'Level 2', 'Level 3', 'Action'].map(label => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-zinc-100">{plans.map(plan => <tr key={plan.id} className={id === plan.id ? 'bg-lime-50' : ''}>
          <th scope="row" className="px-4 py-3">{plan.name}</th>
          <td className="px-4 py-3">v{plan.version}</td>
          {plan.ratesBps.map((rate, index) => <td key={index} className="px-4 py-3 tabular-nums">{rate / 100}%</td>)}
          <td className="px-4 py-2">{plan.id === 'basic' ? 'Fixed default' : <button type="button" disabled={busy} className="min-h-11 px-2 underline underline-offset-4" onClick={() => select(plan.id)}>Edit<span className="sr-only"> {plan.name}</span></button>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <form onSubmit={save} className="mt-5 max-w-2xl space-y-4"><label className="block text-sm font-medium">Edit or create<select value={id} disabled={busy} onChange={event => select(event.target.value)} className={`${fieldClass} mt-2`}><option value="">Create a new plan</option>{plans.filter(plan => plan.id !== 'basic').map(plan => <option key={plan.id} value={plan.id}>{plan.name} · v{plan.version}</option>)}</select></label><label className="block text-sm font-medium">Plan name<input required maxLength={60} value={name} disabled={busy} onChange={event => setName(event.target.value)} placeholder="e.g. Basic, Growth, Partner" className={`${fieldClass} mt-2`} /></label><div className="grid grid-cols-3 gap-2">{rates.map((rate, index) => <label key={index} className="block text-xs font-medium">Level {index + 1} (%)<input aria-label={`Level ${index + 1} commission percent`} required type="number" min="0" max={AFFILIATE_PLAN_MAX_RATES_BPS[index] / 100} step="0.01" value={rate} disabled={busy} onChange={event => setRates(previous => previous.map((value, i) => i === index ? event.target.value : value))} className={`${fieldClass} mt-2`} /></label>)}</div><p className="text-xs leading-5 text-zinc-500">Total: {rates.reduce((sum, rate) => sum + (Number(rate) || 0), 0).toFixed(2)}%. Safety caps: L1 10%, L2 2%, L3 1% (13% maximum across mixed plans). Rates apply to actual cash paid, not credit usage.</p><p className="text-xs leading-5 text-zinc-500">Editing a plan creates a new version for future commissions. No higher-rate plans are activated automatically.</p>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button disabled={busy} className={`${buttonClass} w-full`}>{busy ? 'Saving…' : id ? 'Save new plan version' : 'Create plan'}</button></form></section>;
}
