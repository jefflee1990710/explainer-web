import Link from "next/link";
import { cookies } from "next/headers";
import { usersCollection } from "@/dao";
import { requireScroAdmin } from "@/service/academy/admin";
import { resolveUsersPage, USERS_PAGE_SIZE } from "@/service/academy/admin-users-pagination";
import { DEFAULT_LOCALE, getMessages, isLocaleId, LOCALE_STORAGE_KEY } from "@/util/i18n";

export const dynamic = "force-dynamic";

export default async function ScroAdminUsersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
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
  const users = await collection.find({}, { projection: { _id: 1, name: 1, email: 1, createdAt: 1 } }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * USERS_PAGE_SIZE).limit(USERS_PAGE_SIZE).toArray();
  return <main className="space-y-8">
    <div><h1 className="font-display text-3xl font-bold">{copy.users}</h1><p className="mt-2 text-sm leading-6 text-zinc-600">{copy.usersBody}</p></div>
    <div className="grid gap-4 sm:grid-cols-3">{[[copy.totalUsers, total], [copy.new7d, new7d], [copy.new30d, new30d]].map(([label, count]) => <div key={label} className="rounded-2xl border border-zinc-200 bg-white p-6"><p className="text-sm text-zinc-600">{label}</p><p className="mt-3 font-display text-3xl font-bold">{count.toLocaleString(locale)}</p></div>)}</div>
    <section aria-label={copy.users} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600"><tr>{[copy.name, copy.email, copy.registered].map((label) => <th key={label} scope="col" className="px-5 py-4 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-100">
        {users.length === 0 ? <tr><td colSpan={3} className="px-5 py-12 text-center text-zinc-500">{copy.noUsers}</td></tr> : users.map((user) => <tr key={user._id.toString()}><td className="px-5 py-4">{user.name || "—"}</td><td className="break-all px-5 py-4 text-zinc-600">{user.email || "—"}</td><td className="whitespace-nowrap px-5 py-4 text-zinc-600">{user.createdAt instanceof Date && !Number.isNaN(user.createdAt.getTime()) ? <time dateTime={user.createdAt.toISOString()}>{user.createdAt.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}</time> : "—"}</td></tr>)}
      </tbody></table></div>
      <nav aria-label={copy.page} className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-4 text-sm"><span className="text-zinc-500">{copy.page} {page} / {pages}</span><div className="flex gap-3">{page > 1 && <Link className="inline-flex min-h-11 items-center rounded-lg border border-zinc-200 px-4 hover:bg-zinc-50 focus-visible:outline-2" href={`/scroadmin/users?page=${page - 1}`}>{copy.previous}</Link>}{page < pages && <Link className="inline-flex min-h-11 items-center rounded-lg bg-[#12141c] px-4 text-white hover:bg-zinc-800 focus-visible:outline-2" href={`/scroadmin/users?page=${page + 1}`}>{copy.next}</Link>}</div></nav>
    </section>
    <p className="text-xs leading-5 text-zinc-500">{copy.usersNote} · UTC</p>
  </main>;
}
