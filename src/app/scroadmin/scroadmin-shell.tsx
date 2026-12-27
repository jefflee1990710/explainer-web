"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { ArrowUpRight, BarChart3, BookOpen, Clapperboard, LayoutDashboard, Menu, Route, Server, Users, X } from "lucide-react";
import { BrandMark } from "@/presentation/components/brand-mark";
import { useI18n } from "@/presentation/components/i18n-provider";

export function ScroAdminShell({ email, children }: { email: string; children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groups = [
    { label: t("scroAdmin.workspace"), links: [
      { href: "/scroadmin", label: t("scroAdmin.dashboard"), icon: LayoutDashboard },
      { href: "/scroadmin/users", label: t("scroAdmin.users"), icon: Users },
      { href: "/scroadmin/affiliates", label: "Affiliates", icon: Users },
      { href: "/scroadmin/challenge", label: "Challenge", icon: Clapperboard },
      { href: "/scroadmin/workers", label: "Workers", icon: Server },
    ] },
    { label: t("scroAdmin.insights"), links: [
      { href: "/scroadmin/website", label: t("scroAdmin.websiteFunnel"), icon: Route },
      { href: "/scroadmin/analytics", label: t("scroAdmin.productAnalytics"), icon: BarChart3 },
      { href: "/scroadmin/analytics/directors", label: t("scroAdmin.directors"), icon: Clapperboard },
    ] },
    { label: "Academy", links: [{ href: "/scroadmin/courses", label: t("scroAdmin.courses"), icon: BookOpen }] },
  ];
  const canonicalPath = pathname.replace(/^\/scroadmin\/analysis(?=\/|$)/, "/scroadmin/analytics").replace(/^\/scroadmin\/analytics\/website(?=\/|$)/, "/scroadmin/website");
  const current = groups.flatMap((group) => group.links).find((link) => canonicalPath === link.href || (link.href !== "/scroadmin" && link.href !== "/scroadmin/analytics" && canonicalPath.startsWith(`${link.href}/`)));
  const wide = /^\/scroadmin\/(website|analytics|workers)(\/|$)/.test(canonicalPath);
  function closeDrawer() { drawer.current?.close(); }
  const navigation = (
    <div className="flex h-full flex-col p-5">
      <div className="flex min-h-12 items-center justify-between">
        <BrandMark wordClassName="text-xl font-bold tracking-tight text-white" />
        <button type="button" onClick={closeDrawer} aria-label={t("scroAdmin.closeMenu")} className="rounded-lg p-3 text-zinc-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c6f24b] lg:hidden"><X size={20} aria-hidden="true" /></button>
      </div>
      <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#c6f24b]">Scro Admin</p>
      <nav aria-label={t("scroAdmin.title")} className="mt-9 space-y-8">
        {groups.map((group) => <div key={group.label}>
          <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{group.label}</p>
          <ul className="space-y-1">{group.links.map((link) => {
            const active = current?.href === link.href;
            return <li key={link.href}><Link href={link.href} onClick={closeDrawer} aria-current={active ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6f24b] ${active ? "bg-[#c6f24b] font-semibold text-[#12141c]" : "text-zinc-300 hover:bg-white/10 hover:text-white"}`}><link.icon size={18} aria-hidden="true" />{link.label}</Link></li>;
          })}</ul>
        </div>)}
      </nav>
      <div className="mt-auto pt-10">
        <Link href="/app/canvas" className="flex min-h-11 items-center justify-between rounded-xl border border-white/20 px-3 text-sm text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c6f24b]">{t("scroAdmin.openCanvas")}<ArrowUpRight size={16} aria-hidden="true" /></Link>
        <p className="mt-4 break-all px-3 text-xs leading-5 text-zinc-400">{email}</p>
      </div>
    </div>
  );
  return <div className="min-h-dvh bg-[#f4f4f5] text-[#12141c]">
    <a href="#admin-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#c6f24b] focus:p-3">{t("scroAdmin.skipContent")}</a>
    <aside className="fixed inset-y-0 left-0 hidden w-60 overflow-y-auto bg-[#12141c] lg:block">{navigation}</aside>
    <dialog ref={drawer} aria-label={t("scroAdmin.title")} onClose={() => { document.body.style.overflow = ""; trigger.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }} className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none overflow-y-auto w-72 max-w-[90vw] border-0 bg-[#12141c] p-0 text-white backdrop:bg-black/50">{navigation}</dialog>
    <div className="min-w-0 lg:pl-60">
      <header className="flex min-h-20 items-center gap-4 border-b border-zinc-200 bg-white px-4 sm:px-8">
        <button ref={trigger} type="button" aria-label={t("scroAdmin.openMenu")} aria-haspopup="dialog" onClick={() => { drawer.current?.showModal(); document.body.style.overflow = "hidden"; }} className="rounded-xl border border-zinc-200 p-3 focus-visible:outline-2 focus-visible:outline-[#12141c] lg:hidden"><Menu size={20} aria-hidden="true" /></button>
        <p className="text-sm text-zinc-500">Scro Admin <span aria-hidden="true" className="mx-2 text-zinc-300">/</span> <span className="font-semibold text-[#12141c]">{current?.label}</span></p>
      </header>
      <div id="admin-content" tabIndex={-1} className={`mx-auto px-4 py-8 outline-none sm:px-8 lg:py-10 ${wide ? "w-full max-w-none" : "max-w-6xl"}`}>{children}</div>
    </div>
  </div>;
}
