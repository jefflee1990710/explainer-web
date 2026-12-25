import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, AudioLines, GitBranch, MousePointer2, RefreshCw, Users } from 'lucide-react';
import { canvasLaunchHref } from '@/presentation/components/canvas-launch-href';
import { homeCopy, type HomeLanguage } from './home-copy';

export function HomeCollaboration({ lang, signedIn }: HomeLanguage & { signedIn: boolean }) {
  const c = homeCopy[lang];
  const features = [
    { Icon: GitBranch, title: c.nodes, body: c.nodeText },
    { Icon: Users, title: c.together, body: c.teamText },
    { Icon: RefreshCw, title: c.reuse, body: c.reuseText },
  ];
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-10 py-16 lg:grid-cols-[1fr_1.15fr] lg:gap-16 lg:py-24">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#c6f24b]">{c.team}</p>
        <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-balance sm:text-5xl">{c.title}</h2>
        <ul className="my-8 space-y-6">
          {features.map(({ Icon, title, body }) => (
            <li key={title} className="flex gap-4">
              <Icon aria-hidden className="mt-1 size-5 shrink-0 text-[#c6f24b]" />
              <div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-zinc-400">{body}</p></div>
            </li>
          ))}
        </ul>
        <Link href={canvasLaunchHref(signedIn, 'talking-head')} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 px-5 text-sm font-semibold hover:border-[#c6f24b]">
          {c.launch}<ArrowUpRight aria-hidden size={16} />
        </Link>
      </div>
      {/* Illustrative cursors, not live presence or interactive controls. */}
      <div aria-hidden className="relative aspect-[6/5] overflow-hidden rounded-3xl border border-white/10 bg-[#13151e] text-xs font-medium sm:text-sm" style={{ backgroundImage: 'radial-gradient(#ffffff1a 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
        <svg viewBox="0 0 600 500" className="absolute inset-0 w-full" fill="none" strokeWidth="3">
          <path d="M210 145 C285 145 265 235 350 235" stroke="#c6f24b" />
          <path d="M210 355 C285 355 265 265 350 265" stroke="#ae9aff" />
        </svg>
        <div className="absolute top-[19%] left-[6%] flex h-[20%] w-[31%] flex-col justify-center gap-1 rounded-xl border border-white/15 bg-[#20232e] px-[3%]">
          {c.audio}<AudioLines className="h-1/2 w-full text-[#c6f24b]" preserveAspectRatio="none" />
        </div>
        <div className="absolute top-[56%] left-[6%] h-[30%] w-[31%] overflow-hidden rounded-xl border border-white/15 bg-[#20232e]">
          <div className="relative h-[68%]"><Image fill sizes="180px" className="object-cover object-top" src="/hero/tools/talking-head/center.webp" alt="" /></div>
          <span className="flex h-[32%] items-center px-2">{c.photo}</span>
        </div>
        <div className="absolute top-[20%] left-[55%] h-[60%] w-[37%] overflow-hidden rounded-2xl border border-[#c6f24b]/60 bg-black shadow-xl">
          <Image fill sizes="240px" className="object-cover" src="/hero/tools/talking-head/center.webp" alt="" />
          <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black p-3 pt-10">{c.video}</span>
        </div>
        {['Mia', 'Kai'].map((name, i) => (
          <div key={name} className={`absolute flex items-start ${i ? 'top-[74%] left-[44%] text-[#baa5ff]' : 'top-[11%] left-[33%] text-[#c6f24b]'}`}>
            <MousePointer2 className="size-4 fill-current sm:size-6" />
            <span className={`mt-3 rounded-full px-2 py-0.5 font-bold text-black ${i ? 'bg-[#baa5ff]' : 'bg-[#c6f24b]'}`}>{name}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
