'use client';

import { useEffect, useRef, useState } from 'react';
import { saveAffiliateUserAction } from '@/presentation/actions/affiliate-admin';
import type { AffiliateAdminData } from './affiliate-admin';
import { fieldClass, buttonClass } from './affiliate-admin-format';

export function AffiliateUserEditor({ user, plans, onClose, onComplete }: {
  onClose: () => void;
  user: AffiliateAdminData['users'][number]; plans: AffiliateAdminData['plans']; onComplete: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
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
  return <dialog ref={dialog} aria-labelledby="partner-settings" onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }} className="m-auto w-[min(28rem,94vw)] rounded-2xl bg-white p-6 text-zinc-900 shadow-xl backdrop:bg-black/40">
    <h2 id="partner-settings" className="text-lg font-semibold">Change affiliate plan</h2>
    <p className="mt-1 break-all text-sm text-zinc-600">{user.email || user.id}</p>
    {user.code && <p className="mt-2 text-xs text-zinc-500">Referral code {user.code}</p>}
    <form onSubmit={save} className="mt-5 space-y-4">
      <label className="block text-sm font-medium">Commission plan
        <select value={planId} disabled={busy} onChange={event => setPlanId(event.target.value)} className={`${fieldClass} mt-2`}>
          {!plans.some(plan => plan.id === planId) && <option disabled value={planId}>Unknown plan</option>}
          {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · v{plan.version} · {plan.ratesBps.map(rate => `${rate / 100}%`).join(' / ')}</option>)}
        </select>
      </label>
      <p className="text-xs leading-5 text-zinc-600">Rates are shown for levels 1 / 2 / 3. Changes apply to future commissions only. Existing earnings and balances stay unchanged.</p>
      {plans.length === 1 && <p className="text-sm">Create another plan in the Plans tab to offer more options.</p>}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={event => setEnabled(event.target.checked)} className="size-4 accent-zinc-900" />Enable affiliate earnings
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" className="min-h-11 px-3 text-sm" disabled={busy} onClick={onClose}>Cancel</button>
        <button className={buttonClass} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  </dialog>;
}
