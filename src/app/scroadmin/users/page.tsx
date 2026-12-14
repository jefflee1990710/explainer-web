import Link from "next/link";
import { cookies } from "next/headers";
import { usersCollection } from "@/dao";
import { requireScroAdmin } from "@/service/academy/admin";
import { nextUsersSort, resolveUsersPage, resolveUsersSort, usersPageHref, USERS_PAGE_SIZE, type UsersSortKey } from "@/service/academy/admin-users-pagination";
import { buildAdminUsersPipeline, type AdminUserRow } from "@/service/academy/admin-users-query";
import { DEFAULT_LOCALE, getMessages, isLocaleId, LOCALE_STORAGE_KEY } from "@/util/i18n";

export const dynamic = "force-dynamic";

export default async function ScroAdminUsersPage({ searchParams }: { searchParams: Promise<{ page?: string; sort?: string; direction?: string }> }) {
  // Child pages can execute in parallel with the layout; gate before every account query.
  await requireScroAdmin();
  const [params, jar, collection] = await Promise.all([searchParams, cookies(), usersCollection()]);
  const stored = jar.get(LOCALE_STORAGE_KEY)?.value;
  const locale = isLocaleId(stored) ? stored : DEFAULT_LOCALE;
  const copy = getMessages(locale).scroAdmin;
  const now = new Date();
  const [total, new7d, new30d] = await Promise.all([
    collection.countDocuments({}),
    collection.countDocuments({ createdAt: { $gte: new Date(now.getTime() - 7 * 86400000), $lte: now } }),
    collection.countDocuments({ createdAt: { $gte: new Date(now.getTime() - 30 * 86400000), $lte: now } }),
  ]);
  const page = resolveUsersPage(params.page, total);
  const pages = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const order = resolveUsersSort(params.sort, params.direction);
  const users = await collection.aggregate<AdminUserRow>(buildAdminUsersPipeline(page, order), { allowDiskUse: true }).toArray();
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "code", minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const columns: [UsersSortKey, string][] = [["name", copy.name], ["email", copy.email], ["createdAt", copy.registered], ["remainingUsd", copy.remainingCredit], ["totalTopupUsd", copy.totalTopupCredit]];
  return <main className="space-y-8">
    <div><h1 className="font-display text-3xl font-bold">{copy.users}</h1><p className="mt-2 text-sm leading-6 text-zinc-600">{copy.usersBody}</p></div>
    <div className="grid gap-4 sm:grid-cols-3">{[[copy.totalUsers, total], [copy.new7d, new7d], [copy.new30d, new30d]].map(([label, count]) => <div key={label} className="rounded-2xl border border-zinc-200 bg-white p-6"><p className="text-sm text-zinc-600">{label}</p><p className="mt-3 font-display text-3xl font-bold">{count.toLocaleString(locale)}</p></div>)}</div>
    <section aria-label={copy.users} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600"><tr>{columns.map(([key, label]) => {
          const next = nextUsersSort(order, key);
          return <th key={key} scope="col" aria-sort={order.sort === key ? order.direction === "asc" ? "ascending" : "descending" : undefined} className="px-5 py-2 font-medium"><Link prefetch={false} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded focus-visible:outline-2 focus-visible:outline-offset-2 hover:text-zinc-950" href={usersPageHref(1, next)} aria-label={`${label}: ${next.direction === "asc" ? copy.sortAscending : copy.sortDescending}`}>{label}<span aria-hidden="true">{order.sort === key ? order.direction === "asc" ? "↑" : "↓" : "↕"}</span></Link></th>;
        })}</tr></thead><tbody className="divide-y divide-zinc-100">
        {users.length === 0 ? <tr><td colSpan={5} className="px-5 py-12 text-center text-zinc-500">{copy.noUsers}</td></tr> : users.map((user) => <tr key={user._id.toString()}><td className="px-5 py-4">{user.name || "—"}</td><td className="break-all px-5 py-4 text-zinc-600">{user.email || "—"}</td><td className="whitespace-nowrap px-5 py-4 text-zinc-600">{user.createdAt instanceof Date && !Number.isNaN(user.createdAt.getTime()) ? <time dateTime={user.createdAt.toISOString()}>{user.createdAt.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}</time> : "—"}</td><td className="whitespace-nowrap px-5 py-4 text-right tabular-nums">{money.format(user.remainingUsd)}</td><td className="px-5 py-4 text-right tabular-nums"><span className="whitespace-nowrap">{money.format(user.totalTopupUsd)}</span>{user.topupHistoryIncomplete && <span className="mt-1 block text-xs text-zinc-500">{copy.incompleteTopupHistory}</span>}</td></tr>)}
      </tbody></table></div>
      <nav aria-label={copy.page} className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-4 text-sm"><span className="text-zinc-500">{copy.page} {page} / {pages}</span><div className="flex gap-3">{page > 1 && <Link className="inline-flex min-h-11 items-center rounded-lg border border-zinc-200 px-4 hover:bg-zinc-50 focus-visible:outline-2" prefetch={false} href={usersPageHref(page - 1, order)}>{copy.previous}</Link>}{page < pages && <Link className="inline-flex min-h-11 items-center rounded-lg bg-[#12141c] px-4 text-white hover:bg-zinc-800 focus-visible:outline-2" prefetch={false} href={usersPageHref(page + 1, order)}>{copy.next}</Link>}</div></nav>
    </section>
    <p className="text-xs leading-5 text-zinc-500">{copy.creditDefinitions}</p>
    <p className="text-xs leading-5 text-zinc-500">{copy.usersNote} · UTC</p>
  </main>;
}
