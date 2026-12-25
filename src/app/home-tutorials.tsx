import { HomePreview } from './home-preview';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { listBlogPostsPaginated } from '@/service/blog-post/blog-posts';
import { localePath } from '@/util/seo/public-metadata';
import { homeCopy, type HomeLanguage } from './home-copy';

// Use the blog's publication and language filters; never surface drafts or unrelated posts.
export async function HomeTutorials({ lang }: HomeLanguage) {
  const c = homeCopy[lang];
  const latest = await listBlogPostsPaginated({ locale: lang, tag: 'Canvas Plaza', limit: 3 }).catch(() => null);
  return (
    <section className="mx-auto max-w-6xl border-t border-white/10 py-16 lg:py-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">{c.latest}</h2>
        <Link href={localePath('/posts', lang)} className="inline-flex min-h-11 items-center gap-2 font-semibold text-[#c6f24b] hover:underline">{c.blog}<ArrowUpRight aria-hidden size={18} /></Link>
      </div>
      <div className="mt-8 grid gap-8 md:grid-cols-3">
        {latest?.posts.map(post => (
          <Link href={`/posts/${encodeURIComponent(post.slug)}`} key={post.id} prefetch={false} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-[#c6f24b]">
            <div className="relative mb-5 aspect-video overflow-hidden rounded-xl bg-zinc-900">
              <HomePreview src={post.featureImage} sizes="(min-width:1200px) 365px, (min-width:768px) 31vw, 95vw" />
            </div>
            <time className="text-sm text-zinc-400" dateTime={post.createdAt}>{new Intl.DateTimeFormat(lang, {dateStyle: 'medium', timeZone: 'Asia/Hong_Kong'}).format(new Date(post.createdAt))}</time>
            <h3 className="mt-2 text-xl leading-snug font-semibold tracking-tight group-hover:text-[#c6f24b]">{post.title}</h3>
          </Link>
        ))}
      </div>
    </section>
  );
}
