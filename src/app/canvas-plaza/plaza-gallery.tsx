"use client";

import { useRef, useState } from "react";
import Link from 'next/link';
import { commerceTemplates, commerceLocale, guidePath } from '@/service/canvas/commerce/catalog';
import { useSearchParams } from "next/navigation";
import { listPlazaAction } from "@/presentation/actions/canvas-plaza";
import { useI18n } from "@/presentation/components/i18n-provider";
import { PlazaDialog } from "./plaza-dialog";
import { PlazaResultPreview } from './plaza-result-preview';

type Page = Awaited<ReturnType<typeof listPlazaAction>>;

export function PlazaGallery({ initial, signedIn }: { initial: Page | null; signedIn: boolean }) {
  const { locale } = useI18n();
  const zh = locale.startsWith("zh");
  const [page, setPage] = useState(initial);
  const [failed, setFailed] = useState(!initial);
  const [busy, setBusy] = useState(false);
  const selected = useSearchParams().get("id");
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  // Native history keeps already loaded pages and scroll position intact.
  function select(id?: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("id", id);
    else url.searchParams.delete("id");
    window.history.replaceState(null, "", url);
  }

  async function loadMore() {
    setBusy(true);
    setFailed(false);
    try {
      const next = await listPlazaAction(page?.cursor);
      const items = page?.items ?? [];
      const seen = new Set(items.map(item => item.id));
      setPage({ ...next, items: [...items, ...next.items.filter(item => !seen.has(item.id))] });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16 lg:px-8">
      <h1 ref={heading} tabIndex={-1} className="text-4xl font-bold tracking-tight sm:text-5xl">
        {zh ? (locale === "zh-Hans" ? "Canvas 广场" : "Canvas 廣場") : "Canvas Plaza"}
      </h1>
      <p className="mt-4 mb-9 text-base leading-relaxed text-zinc-300">
        {zh ? "打開作品，看看創作者如何串接節點，再用自己的素材試做。" : "Explore how creators connect their nodes, then try a workflow with your own media."}
      </p>
      <ul className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {page?.items.map(item => (
          <li key={item.id}>
            <button type="button" aria-haspopup="dialog" className="group block w-full cursor-pointer rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#A3FF47]"
              onClick={event => { trigger.current = event.currentTarget; select(item.id); }}>
              <span className="block aspect-[4/3] overflow-hidden rounded-xl bg-[#151922]">
                <PlazaResultPreview result={item.result} coverUrl={item.coverUrl} title={item.title} />
              </span>
              <span className="mt-3 line-clamp-2 text-base font-semibold wrap-anywhere group-hover:text-[#A3FF47]">{item.title}</span>
            </button>
            {commerceTemplates.filter(t => t.id === item.id).map(t => (
              <Link key={t.slug} className="mt-2 inline-block text-sm font-medium text-[#A3FF47] hover:underline" href={guidePath(t.slug, commerceLocale(locale))}>
                {locale === 'zh-Hans' ? '快速使用与教程' : zh ? '快速使用與教學' : 'Quick Run & guide'} →
              </Link>
            ))}
          </li>
        ))}
      </ul>
      <div className="mt-10 text-center text-sm text-zinc-300" aria-live="polite">
        {page && !page.items.length && !page.cursor && (zh ? "目前還沒有公開作品。" : "No canvases have been published yet.")}
        {failed && <p role="alert" className="mb-4">{zh ? "無法載入作品，請再試一次。" : "Couldn't load canvases. Please try again."}</p>}
        {(!page || page.cursor) && <button type="button" onClick={loadMore} disabled={busy}
          className="cursor-pointer rounded-full border border-white/25 px-6 py-3 font-semibold text-white hover:bg-white/10 disabled:opacity-60">
          {busy ? (zh ? "載入中…" : "Loading…") : failed ? (zh ? "重試" : "Retry") : (zh ? "載入更多" : "Load more")}
        </button>}
      </div>
      {selected && <PlazaDialog key={selected} id={selected} signedIn={signedIn} onDismiss={() => {
        select();
        requestAnimationFrame(() => (trigger.current ?? heading.current)?.focus({ preventScroll: true }));
      }} />}
    </main>
  );
}
