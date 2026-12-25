import { HomePreview } from './home-preview';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { listFeaturedPreviews } from '@/service/canvas/sharing/plaza';
import { guidePath } from '@/service/canvas/commerce/catalog';
import { localePath } from '@/util/seo/public-metadata';
import { featuredWorkflows, homeCopy, type HomeLanguage } from './home-copy';

export async function HomePlaza({ lang }: HomeLanguage) {
  const c = homeCopy[lang];
  const previews = await listFeaturedPreviews(featuredWorkflows.map(item => item.id)).catch(() => null);
  return (
    <section className="mx-auto max-w-6xl border-t border-white/10 py-16 lg:py-24">
      <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#c6f24b]">Canvas Plaza</p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">{c.plaza}</h2>
          <p className="mt-4 leading-7 text-zinc-400">{c.description}</p>
        </div>
        <Link className="inline-flex min-h-11 items-center gap-2 font-semibold text-[#c6f24b] hover:underline" href={localePath('/canvas-plaza', lang)}>{c.browse}<ArrowUpRight aria-hidden size={18} /></Link>
      </div>
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {featuredWorkflows.map(item => {
          const src = previews?.get(item.id);
          if (!src) return null;
          const href = 'slug' in item ? guidePath(item.slug, lang) : localePath(`/canvas-plaza?id=${item.id}`, lang);
          return (
            <Link key={item.id} href={href} prefetch={false} className="group relative isolate flex aspect-[4/3] items-end justify-between overflow-hidden rounded-2xl bg-zinc-900 p-5 ring-1 ring-white/10 transition-shadow hover:ring-[#c6f24b] focus-visible:outline-2 focus-visible:outline-[#c6f24b]">
              <div className="absolute inset-0 -z-20">
                <HomePreview src={src} sizes="(min-width:1024px) 370px, (min-width:640px) 46vw, 95vw" />
              </div>
              <div className="absolute inset-0 -z-10 bg-linear-to-t from-black/95 via-black/10 to-transparent" />
              <h3 className="text-xl font-bold tracking-tight">{item[lang]}</h3><ArrowUpRight aria-hidden className="shrink-0 group-hover:text-[#c6f24b]" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
