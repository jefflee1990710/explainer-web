'use client';

import { useState } from 'react';
import { resolveAffiliatePayoutAction } from '@/presentation/actions/affiliate-admin';
import type { AffiliateAdminData } from './affiliate-admin';
import { money, fieldClass, buttonClass } from './affiliate-admin-format';

type Payouts = NonNullable<AffiliateAdminData['selected']>['payouts'];
export function AffiliatePayouts({ payouts, onComplete }: { payouts: Payouts; onComplete: (message: string) => void }) {
  const [active, setActive] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<'paid' | 'rejected'>('paid');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function review(id: string) { setActive(id); setReference(''); setReason(''); setConfirmed(false); setError(''); }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!active || !confirmed) return;
    setBusy(true); setError('');
    try {
      const result = await resolveAffiliatePayoutAction({ id: active, outcome, reference, reason });
      if (!result.ok) setError(result.error);
      else { setActive(null); onComplete(outcome === 'paid' ? 'Payout recorded as paid. No money transfer was initiated.' : 'Payout rejected and held funds released.'); }
    } catch { setError('Could not resolve this request. Refresh before trying again.'); }
    finally { setBusy(false); }
  }
  return <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white"><div className="border-b border-zinc-200 p-5"><h2 className="text-lg font-semibold">Cashout review</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-600">Manual settlement only. This page does not send money. Verify the recipient’s payout details through your approved process, pay externally, then record the transaction reference. Rejecting a verified request returns its held balance.</p></div><ul className="divide-y divide-zinc-100">{payouts.map(payout => <li key={payout.id} className="p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold tabular-nums">{money(payout.amountCents)} <span className="ml-2 rounded-full bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600">{payout.status}</span></p><p className="mt-2 break-all text-xs text-zinc-500">{new Date(payout.createdAt).toISOString().slice(0, 10)} UTC · {payout.id}</p>{payout.paymentReference && <p className="mt-1 break-all text-xs text-zinc-600">Payment reference: {payout.paymentReference}</p>}{payout.resolutionReason && <p className="mt-1 text-xs text-zinc-600">{payout.resolutionReason}</p>}</div>{payout.status === 'pending' && <button type="button" disabled={!payout.holdVerified || busy} onClick={() => review(payout.id)} className={buttonClass}>Review request</button>}</div>{payout.status === 'pending' && !payout.holdVerified && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">Legacy request: fund hold is not verified. Reconcile the wallet and ledger before settlement; no automatic debit or refund is allowed here.</p>}{active === payout.id && <form onSubmit={submit} className="mt-5 max-w-2xl space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4"><label className="block text-sm font-medium">Decision<select disabled={busy} value={outcome} onChange={event => { setOutcome(event.target.value as typeof outcome); setConfirmed(false); }} className={`${fieldClass} mt-2`}><option value="paid">Record an external payment</option><option value="rejected">Reject and release held funds</option></select></label>{outcome === 'paid' && <label className="block text-sm font-medium">External payment reference<input required value={reference} maxLength={200} disabled={busy} onChange={event => setReference(event.target.value)} className={`${fieldClass} mt-2`} /></label>}<label className="block text-sm font-medium">{outcome === 'rejected' ? 'Rejection reason' : 'Operator note'}<input required={outcome === 'rejected'} maxLength={500} disabled={busy} value={reason} onChange={event => setReason(event.target.value)} className={`${fieldClass} mt-2`} /></label><label className="flex items-start gap-3 text-sm leading-6"><input required type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} className="mt-1 size-4 shrink-0 accent-zinc-900" />{outcome === 'paid' ? `I confirm ${money(payout.amountCents)} has already been paid externally to this partner. This only updates the accounting record.` : `I confirm this rejection will return ${money(payout.amountCents)} to the partner’s available affiliate balance.`}</label>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div className="flex flex-wrap gap-3"><button disabled={busy || !confirmed} className={buttonClass}>{busy ? 'Saving…' : outcome === 'paid' ? 'Confirm already paid' : 'Reject & release funds'}</button><button type="button" disabled={busy} onClick={() => setActive(null)} className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 text-sm">Cancel</button></div></form>}</li>)}</ul>{!payouts.length && <p className="p-8 text-center text-sm text-zinc-500">No cashout requests for this partner.</p>}</section>;
}
