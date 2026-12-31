'use client';

import { Tabs } from 'radix-ui';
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
  const [editing, setEditing] = useState<string>();
  const partner = data.users.find(user => user.id === editing);
  const selected = data.users.find(user => user.id === data.selected?.id);
  function complete(text: string) { setMessage(text); router.refresh(); }
  return <main className="w-full min-w-0 space-y-7">
    <header className="max-w-3xl"><h1 className="font-display text-3xl font-bold tracking-tight">Affiliate operations</h1><p className="mt-2 text-sm leading-6 text-zinc-600">Manage partner access, commission plans and cashout records. Wallet amounts are USD, separate from generation credits.</p></header>
    {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</p>}
    <Tabs.Root defaultValue="users" onValueChange={() => setMessage('')}>
      <Tabs.List aria-label="Affiliate management" className="mb-5 flex gap-6 border-b border-zinc-200">
        {['Users', 'Plans'].map(label => <Tabs.Trigger key={label} value={label.toLowerCase()}
          className="min-h-11 cursor-pointer border-b-2 border-transparent px-2 text-sm font-semibold text-zinc-600 focus-visible:outline-2 data-[state=active]:border-zinc-900 data-[state=active]:text-zinc-950">{label}</Tabs.Trigger>)}
      </Tabs.List>
      <Tabs.Content value="users" className="space-y-6">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white" aria-labelledby="partners-heading">
        <div className="border-b border-zinc-200 p-5"><h2 id="partners-heading" className="text-lg font-semibold">Users & balances</h2><form action="/scroadmin/affiliates" className="mt-4 flex gap-2"><label className="sr-only" htmlFor="affiliate-search">Search users by name or email</label><input id="affiliate-search" name="query" defaultValue={query} placeholder="Search name or email" maxLength={120} className={fieldClass} /><button className={buttonClass}>Search</button></form><p className="mt-2 text-xs text-zinc-500">Showing up to 50 matches. Select a plan to update earnings or access. Select a partner to see cashouts and ledger entries.</p></div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-zinc-600"><tr>
              {['Partner', 'Plan', 'Access', 'Available', 'Paid', 'Lifetime'].map(label => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {data.users.map(user => <tr key={user.id} className={user.id === selected?.id ? 'bg-lime-50' : 'hover:bg-zinc-50'}>
                <td className="px-4 py-4">
                  <Link href={`/scroadmin/affiliates?query=${encodeURIComponent(query)}&userId=${user.id}`} className="block rounded font-semibold underline-offset-4 hover:underline focus-visible:outline-2">
                    {user.name || 'Unnamed user'}<span className="mt-1 block break-all text-xs font-normal text-zinc-500">{user.email || user.id}</span>
                  </Link>
                </td>
                <td className="px-4 py-2">
                  <button type="button" aria-haspopup="dialog" onClick={() => setEditing(user.id)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-zinc-300 bg-white px-3 font-medium hover:bg-zinc-100 focus-visible:outline-2">
                    {data.plans.find(plan => plan.id === user.planId)?.name ?? 'Unknown plan'}
                    <span className="sr-only">Change plan for {user.email || user.id}</span>
                    <span aria-hidden="true" className="size-2 rotate-45 border-r border-b border-zinc-500" />
                  </button>
                </td>
                <td className="px-4 py-4"><span className={`inline-block rounded-full px-2 py-1 text-xs font-medium ${user.enabled ? 'bg-emerald-50 text-emerald-800' : 'bg-zinc-100 text-zinc-600'}`}>{user.enabled ? 'Enabled' : 'Disabled'}</span></td>
                {[user.pendingCents, user.paidCents, user.lifetimeEarnedCents].map((value, index) => <td key={index} className="whitespace-nowrap px-4 py-4 tabular-nums">{money(value)}</td>)}
              </tr>)}
              {!data.users.length && <tr><td colSpan={6} className="px-5 py-12 text-center text-zinc-500">No matching users.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {partner && <AffiliateUserEditor key={partner.id} user={partner} plans={data.plans} onClose={() => setEditing(undefined)}
        onComplete={text => { setEditing(undefined); complete(text); }} />}
    {data.selected && <>
      <AffiliatePayouts payouts={data.selected.payouts} onComplete={complete} />
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white"><div className="border-b border-zinc-200 p-5"><h2 className="text-lg font-semibold">Commission & wallet ledger</h2><p className="mt-1 text-xs text-zinc-500">Recent entries for the selected partner. Plan changes never recalculate historical commissions. Dates use UTC.</p></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-zinc-50 text-zinc-600"><tr>{['Date (UTC)', 'Event', 'Amount', 'Reference'].map(label => <th key={label} scope="col" className="px-5 py-3 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-100">{data.selected.ledger.map(entry => <tr key={entry.id}><td className="whitespace-nowrap px-5 py-3 text-zinc-500">{new Date(entry.createdAt).toISOString().slice(0, 16).replace('T', ' ')}</td><td className="px-5 py-3">{entry.kind}</td><td className={`whitespace-nowrap px-5 py-3 font-medium tabular-nums ${entry.amountCents < 0 ? 'text-zinc-700' : 'text-emerald-700'}`}>{money(entry.amountCents)}</td><td className="max-w-sm break-all px-5 py-3 font-mono text-xs text-zinc-500">{entry.eventKey}</td></tr>)}{!data.selected.ledger.length && <tr><td colSpan={4} className="px-5 py-10 text-center text-zinc-500">No ledger entries yet.</td></tr>}</tbody></table></div></section>
    </>}
      </Tabs.Content>
      <Tabs.Content value="plans"><AffiliatePlanEditor plans={data.plans} onComplete={complete} /></Tabs.Content>
    </Tabs.Root>
  </main>;
}
