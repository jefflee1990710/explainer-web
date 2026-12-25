import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAuthSession } from '@/service/auth';
import { PolicyLayout } from '@/presentation/components/legal/policy-layout';
import { getSiteUrl } from '@/util/app-url';
import { absolutePublicUrl, localePath, openGraphLocale } from '@/util/seo/public-metadata';
import { publishedPlazaIds, readPublication } from '@/service/canvas/sharing/plaza';
import { commerceTemplates, commerceLocale, commerceLocales, guideAlternates, guideLanguage, guidePath } from '@/service/canvas/commerce/catalog';
import { commerceEstimate } from '@/service/canvas/commerce/estimate';
import { commerceGuide } from '@/service/canvas/commerce/guides';
import { PlazaMedia } from '../plaza-media';
import { GuideActions } from './guide-actions';

const labels = {
  en: ['Example input', 'Generated result', 'Example brief', 'How to use this template', 'Before you publish', 'Common questions', 'Related templates', 'Free to browse and copy. Generation uses credits only after confirmation.', 'Estimated media cost', 'Text tokens are extra.', 'AI-generated sample product and output. Check details against your own item.', 'images', 'videos', 'See the quote before running.'],
  'zh-Hant': ['示範輸入', '生成效果', '示範需求', '三步開始', '上架前檢查', '常見問題', '相關模板', '免費瀏覽及複製。確認執行後才會扣除生成費用。', '預計媒體費用', '文字按用量另計。', '示範商品及效果均由 AI 生成，請以實物核對細節。', '張圖片', '條影片', '執行前請查看報價。'],
  'zh-Hans': ['示例输入', '生成效果', '示例需求', '三步开始', '上架前检查', '常见问题', '相关模板', '免费浏览和复制，确认运行后才会扣除生成费用。', '预计媒体费用', '文字按用量另计。', '示例商品和效果均由 AI 生成，请对照实物检查细节。', '张图片', '条视频', '运行前请查看报价。'],
};
type Props = { params: Promise<{slug:string}>; searchParams: Promise<{hl?:string|string[]}> };
// Request-local only: unpublishing must remove the example, metadata and copy action together.
const liveGuide = cache(async (slug:string) => {
  const template = commerceTemplates.find(t => t.slug === slug);
  if (!template) notFound();
  const post = await readPublication(template.id);
  if (!post) notFound();
  return { template, post };
});
async function view(props: Props) {
  const {slug} = await props.params;
  const locale = commerceLocale((await props.searchParams).hl);
  const {template,post} = await liveGuide(slug);
  const guide = commerceGuide(template.index, guideLanguage(locale));
  const path = guidePath(slug, locale);
  return {template,post,guide,locale,path,url:absolutePublicUrl(getSiteUrl(),path)};
}
export async function generateMetadata(props: Props): Promise<Metadata> {
  const {template,post,guide,locale,url} = await view(props);
  const {title,description} = guide;
  const images = [post.result.kind === 'image' ? post.result.url : post.coverUrl];
  return {title,description,referrer:'no-referrer',
    alternates:{canonical:url,languages:guideAlternates(getSiteUrl(),template.slug)},
    openGraph:{title,description,images,url,type:'article',locale:openGraphLocale(locale),siteName:'Scro'},
    twitter:{card:'summary_large_image',title,description,images}};
}

export default async function CommercePage(props: Props) {
  const [{template,post,guide,locale,path,url},session] = await Promise.all([view(props),getAuthSession()]);
  const [before,after,brief,how,checks,faq,more,notice,price,token,disclaimer,images,videos,fallback] = labels[locale];
  const candidates = commerceTemplates.filter(t=>guide.related.includes(t.index) && t.index!==template.index);
  const live = await publishedPlazaIds(candidates.map(t=>t.id));
  const related = candidates.filter(t=>live.has(t.id));
  const estimate = commerceEstimate(post.graph.nodes);
  const schema = {'@context':'https://schema.org','@graph':[
    {'@type':'Article',headline:guide.title,description:guide.description,mainEntityOfPage:url,inLanguage:locale,
      image:post.result.kind==='image'?[post.coverUrl,post.result.url]:[post.coverUrl],author:{'@type':'Organization',name:'Scro'}},
    {'@type':'FAQPage',mainEntity:guide.faq.map(({q,a})=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))},
  ]};
  const example = post.graph.nodes.find(n=>n.id===post.coverId)?.type==='media' && post.coverId!==post.resultId;
  return <PolicyLayout>
    <main lang={locale} className="mx-auto max-w-7xl px-5 py-10 sm:px-8 lg:py-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,'\\u003c')}} />
      <nav className="mb-10 flex flex-wrap items-center justify-between gap-4 text-sm text-zinc-300">
        <Link href={localePath('/canvas-plaza',locale)} className="hover:text-[#A3FF47]">← Canvas Plaza</Link>
        <div className="flex gap-4">{commerceLocales.map((code,i)=><Link key={code} href={guidePath(template.slug,code)} hrefLang={code} aria-current={locale===code?'page':undefined} className="hover:underline aria-[current=page]:text-[#A3FF47]">{['English','繁中','简中'][i]}</Link>)}</div>
      </nav>
      <article>
        <header className="grid items-center gap-10 lg:grid-cols-[4fr_5fr]">
          <div>
            <p className="mb-5 text-xs font-bold tracking-widest text-[#A3FF47]">E-COMMERCE STUDIO / {String(template.index).padStart(2,'0')}</p>
            <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">{guide.title}</h1>
            <p className="mt-5 text-lg leading-relaxed text-zinc-300">{guide.intro}</p>
            <GuideActions id={template.id} version={post.version.toHexString()} signedIn={!!session} path={path} locale={locale}/>
            <p className="mt-5 text-sm text-zinc-300">{estimate ? <>{[estimate.images && `${estimate.images} ${images}`,estimate.videos && `${estimate.videos} ${videos}`].filter(Boolean).join(' + ')} · {price} <strong className="text-white">US${estimate.mediaUsd}</strong> {estimate.texts>0 && token}</> : fallback}</p>
            <p className="mt-2 text-sm text-zinc-400">{notice}</p>
          </div>
          <figure>
            <div className={example?'grid grid-cols-[2fr_3fr] items-center gap-3':''}>
              {example && <div><p className="mb-3 text-sm text-zinc-300">{before}</p><PlazaMedia kind="image" url={post.coverUrl} title={`${guide.keyword} · ${before}`}/></div>}
              <div><p className="mb-3 text-sm text-[#A3FF47]">{after}</p><PlazaMedia {...post.result} title={`${guide.keyword} · ${after}`}/></div>
            </div>
            <figcaption className="mt-4 text-sm text-zinc-400">{disclaimer}</figcaption>
          </figure>
        </header>
        <div className="mt-16 grid gap-10 border-t border-white/15 pt-10 md:grid-cols-2 md:gap-16">
          <section><h2 className="text-2xl font-semibold">{how}</h2>
            <ol className="mt-5 space-y-5">{guide.steps.map((step,i)=><li key={step} className="flex gap-4 leading-7 text-zinc-200"><span className="font-mono text-[#A3FF47]">0{i+1}</span>{step}</li>)}</ol>
          </section>
          <section><h2 className="text-2xl font-semibold">{brief}</h2><p className="mt-5 leading-7 text-zinc-300">{guide.example}</p>
            <h3 className="mt-6 font-bold">{checks}</h3><ul className="mt-3 list-disc space-y-2 pl-5 leading-7 text-zinc-300">{guide.tips.map(t=><li key={t}>{t}</li>)}</ul>
          </section>
        </div>
        <section className="mt-14"><h2 className="mb-4 text-2xl font-semibold">{faq}</h2>{guide.faq.map(({q,a})=><details key={q} className="border-t border-white/15 py-5"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-3 max-w-3xl leading-7 text-zinc-300">{a}</p></details>)}</section>
        {related.length>0 && <section className="mt-10"><h2 className="mb-4 text-2xl font-semibold">{more}</h2>{related.map(t=><Link key={t.slug} href={guidePath(t.slug,locale)} className="block py-2 text-[#A3FF47] hover:underline">{commerceGuide(t.index,guideLanguage(locale)).title} →</Link>)}</section>}
      </article>
    </main>
  </PolicyLayout>;
}
