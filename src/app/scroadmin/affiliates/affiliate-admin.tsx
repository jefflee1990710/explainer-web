'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { getAffiliateAdminDataAction } from '@/presentation/actions/affiliate-admin';
import { AffiliateUserEditor } from './affiliate-user-editor';
import { AffiliatePlanEditor } from './affiliate-plan-editor';
import { AffiliatePayouts } from './affiliate-payouts';

export type AffiliateAdminData = Awaited<ReturnType<typeof getAffiliateAdminDataAction>>;
import { money, fieldClass, buttonClass } from './affiliate-admin-format';

export function AffiliateAdmin({ data, query }: { data: AffiliateAdminData; query: string }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const selected = data.users.find(user => user.id === data.selected?.id);
  function complete(text: string) { setMessage(text); router.refresh(); }
  return <main className="space-y-7">
    <header className="max-w-3xl"><h1 className="font-display text-3xl font-bold tracking-tight">Affiliate operations</h1><p className="mt-2 text-sm leading-6 text-zinc-600">Manage partner access, commission plans and cashout records. Wallet amounts are USD, separate from generation credits.</p></header>
    {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</p>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white" aria-labelledby="partners-heading">
        <div className="border-b border-zinc-200 p-5"><h2 id="partners-heading" className="text-lg font-semibold">Users & balances</h2><form action="/scroadmin/affiliates" className="mt-4 flex gap-2"><label className="sr-only" htmlFor="affiliate-search">Search users by name or email</label><input id="affiliate-search" name="query" defaultValue={query} placeholder="Search name or email" maxLength={120} className={fieldClass} /><button className={buttonClass}>Search</button></form><p className="mt-2 text-xs text-zinc-500">Showing up to 50 matches. Search to find a specific account.</p></div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-zinc-50 text-zinc-600"><tr>{['Partner', 'Plan / access', 'Available', 'Paid', 'Lifetime'].map(label => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-100">{data.users.map(user => <tr key={user.id} className={user.id === selected?.id ? 'bg-lime-50' : 'hover:bg-zinc-50'}><td className="px-4 py-4"><Link href={`/scroadmin/affiliates?query=${encodeURIComponent(query)}&userId=${user.id}`} className="block rounded font-semibold underline-offset-4 hover:underline focus-visible:outline-2">{user.name || 'Unnamed user'}<span className="mt-1 block break-all text-xs font-normal text-zinc-500">{user.email || user.id}</span></Link></td><td className="px-4 py-4"><span className={`inline-block rounded-full px-2 py-1 text-xs font-medium ${user.enabled ? 'bg-emerald-50 text-emerald-800' : 'bg-zinc-100 text-zinc-600'}`}>{user.enabled ? 'Enabled' : 'Disabled'}</span><span className="mt-1 block text-xs text-zinc-500">{data.plans.find(plan => plan.id === user.planId)?.name || 'Basic (default)'}</span></td>{[user.pendingCents, user.paidCents, user.lifetimeEarnedCents].map((value, index) => <td key={index} className="whitespace-nowrap px-4 py-4 tabular-nums">{money(value)}</td>)}</tr>)}{!data.users.length && <tr><td colSpan={5} className="px-5 py-12 text-center text-zinc-500">No matching users.</td></tr>}</tbody></table></div>
      </section>
      <aside className="space-y-5">{selected ? <AffiliateUserEditor key={`${selected.id}-${selected.enabled}-${selected.planId}`} user={selected} plans={data.plans} onComplete={complete} /> : <section className="rounded-2xl border border-dashed border-zinc-300 p-6 text-sm leading-6 text-zinc-600">Select a user to manage access and plan assignment, inspect their ledger and review cashout requests.</section>}<AffiliatePlanEditor plans={data.plans} onComplete={complete} /></aside>
    </div>
    {data.selected && <>
      <AffiliatePayouts payouts={data.selected.payouts} onComplete={complete} />
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white"><div className="border-b border-zinc-200 p-5"><h2 className="text-lg font-semibold">Commission & wallet ledger</h2><p className="mt-1 text-xs text-zinc-500">Recent entries for the selected partner. Plan changes never recalculate historical commissions. Dates use UTC.</p></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-zinc-50 text-zinc-600"><tr>{['Date (UTC)', 'Event', 'Amount', 'Reference'].map(label => <th key={label} scope="col" className="px-5 py-3 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-100">{data.selected.ledger.map(entry => <tr key={entry.id}><td className="whitespace-nowrap px-5 py-3 text-zinc-500">{new Date(entry.createdAt).toISOString().slice(0, 16).replace('T', ' ')}</td><td className="px-5 py-3">{entry.kind}</td><td className={`whitespace-nowrap px-5 py-3 font-medium tabular-nums ${entry.amountCents < 0 ? 'text-zinc-700' : 'text-emerald-700'}`}>{money(entry.amountCents)}</td><td className="max-w-sm break-all px-5 py-3 font-mono text-xs text-zinc-500">{entry.eventKey}</td></tr>)}{!data.selected.ledger.length && <tr><td colSpan={4} className="px-5 py-10 text-center text-zinc-500">No ledger entries yet.</td></tr>}</tbody></table></div></section>
    </>}
  </main>;
}
