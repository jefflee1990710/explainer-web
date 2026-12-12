import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowUpRight } from "lucide-react";
import { listAcademyCourses } from "@/service/academy/courses";
import { requireScroAdmin } from "@/service/academy/admin";
import { usersCollection } from "@/dao";
import { DEFAULT_LOCALE, getMessages, isLocaleId, LOCALE_STORAGE_KEY } from "@/util/i18n";

export const dynamic = "force-dynamic";

export default async function ScroAdminHomePage() {
  await requireScroAdmin();
  const [courses, jar, collection] = await Promise.all([listAcademyCourses({ includeUnpublished: true }), cookies(), usersCollection()]);
  const total = await collection.countDocuments({});
  const stored = jar.get(LOCALE_STORAGE_KEY)?.value;
  const locale = isLocaleId(stored) ? stored : DEFAULT_LOCALE;
  const copy = getMessages(locale).scroAdmin;
  const published = courses.filter((course) => course.published).length;
  const destinations = [
    { href: "/scroadmin/website", title: copy.websiteFunnel, detail: "Website → Auth → Canvas", primary: true },
    { href: "/scroadmin/analytics", title: copy.productAnalytics, detail: copy.insights },
    { href: "/scroadmin/analytics/directors", title: copy.directors, detail: "Canvas" },
  ];
  return <main className="space-y-8">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Scro Admin</p><h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">{copy.dashboard}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">{copy.dashboardBody}</p></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <Link href="/scroadmin/users" className="group rounded-2xl border border-zinc-200 bg-white p-6 hover:border-zinc-400 focus-visible:outline-2"><div className="flex items-center justify-between text-sm text-zinc-600">{copy.totalUsers}<ArrowUpRight size={18} aria-hidden="true" /></div><p className="mt-4 font-display text-4xl font-bold">{total.toLocaleString(locale)}</p><p className="mt-2 text-sm text-zinc-500">{copy.users}</p></Link>
      <Link href="/scroadmin/courses" className="rounded-2xl border border-zinc-200 bg-white p-6 hover:border-zinc-400 focus-visible:outline-2"><div className="flex items-center justify-between text-sm text-zinc-600">Academy<ArrowUpRight size={18} aria-hidden="true" /></div><p className="mt-4 font-display text-4xl font-bold">{courses.length}</p><p className="mt-2 text-sm text-zinc-500">{published} {copy.published.toLowerCase()} · {copy.openCourses}</p></Link>
    </div>
    <section aria-labelledby="insights-heading"><h2 id="insights-heading" className="mb-4 text-lg font-semibold">{copy.insights}</h2><div className="grid gap-4 xl:grid-cols-3">{destinations.map((item) => <Link key={item.href} href={item.href} className={`flex min-h-40 flex-col justify-between rounded-2xl border p-6 focus-visible:outline-2 focus-visible:outline-offset-4 ${item.primary ? "border-[#12141c] bg-[#12141c] text-white hover:bg-zinc-800" : "border-zinc-200 bg-white hover:border-zinc-400"}`}><div className="flex items-start justify-between gap-4"><h3 className="font-semibold">{item.title}</h3><ArrowUpRight size={18} aria-hidden="true" /></div><p className={`mt-6 text-sm ${item.primary ? "text-[#c6f24b]" : "text-zinc-500"}`}>{item.detail}</p></Link>)}</div></section>
  </main>;
}
