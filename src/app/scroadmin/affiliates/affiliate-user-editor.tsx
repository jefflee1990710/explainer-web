'use client';

import { useState } from 'react';
import { saveAffiliateUserAction } from '@/presentation/actions/affiliate-admin';
import type { AffiliateAdminData } from './affiliate-admin';
import { fieldClass, buttonClass } from './affiliate-admin-format';

export function AffiliateUserEditor({ user, plans, onComplete }: {
  user: AffiliateAdminData['users'][number]; plans: AffiliateAdminData['plans']; onComplete: (message: string) => void;
}) {
  const [enabled, setEnabled] = useState(user.enabled);
  const [planId, setPlanId] = useState(user.planId || 'basic');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await saveAffiliateUserAction({ userId: user.id, enabled, planId });
      if (!result.ok) setError(result.error); else onComplete('Affiliate access and plan assignment saved.');
    } catch { setError('Could not save this user. Refresh and try again.'); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">Partner settings</h2><p className="mt-1 break-all text-sm text-zinc-600">{user.email || user.id}</p>{user.code && <p className="mt-2 text-xs text-zinc-500">Referral code <span className="font-mono text-zinc-900">{user.code}</span></p>}<form onSubmit={save} className="mt-5 space-y-4"><label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium"><input type="checkbox" checked={enabled} disabled={busy} onChange={event => setEnabled(event.target.checked)} className="size-4 accent-zinc-900" />Enable affiliate earnings</label><label className="block text-sm font-medium">Commission plan<select value={planId} disabled={busy} onChange={event => setPlanId(event.target.value)} className={`${fieldClass} mt-2`}>{plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · v{plan.version}</option>)}</select></label><p className="text-xs leading-5 text-zinc-500">Changes affect future commission processing only. Existing balances and referral relationships are retained.</p>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button className={`${buttonClass} w-full`} disabled={busy}>{busy ? 'Saving…' : 'Save partner settings'}</button></form></section>;
}
