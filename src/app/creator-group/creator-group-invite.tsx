import Image from 'next/image';
import { ArrowUpRight, BookOpen, Gift, Layers, MessageSquareText } from 'lucide-react';
import { TELEGRAM_COMMUNITY_URL } from '@/presentation/components/telegram-community-copy';

const benefits = [
  { icon: BookOpen, title: 'Free AI tutorials', body: 'Step-by-step guides for images, product visuals, animation and video.' },
  { icon: MessageSquareText, title: 'Prompts you can use', body: 'Copy, adapt and experiment with practical creative prompts.' },
  { icon: Layers, title: 'Resources & Canvas workflows', body: 'Discover sample assets and reusable workflows for your next idea.' },
  { icon: Gift, title: 'Occasional free credits', body: 'Watch for limited-time Scro credit offers. Eligibility and terms apply.' },
];

export function CreatorGroupInvite() {
  return <main lang="en" className="mx-auto max-w-3xl px-5 pb-16 pt-8 text-center sm:px-8 sm:pt-10">
    <h1 className="sr-only">Scro Creator Community — Free AI tutorials, prompts and resources</h1>
    {/* Keep the artwork and its printed CTA inside one accessible link. */}
    <a href={TELEGRAM_COMMUNITY_URL} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl ring-1 ring-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">
      <Image src="/creator-group.jpg" alt="Join the Scro Creator channel on Telegram for free tutorials, prompts and creative resources" width={1600} height={900} sizes="(min-width: 768px) 704px, (min-width: 640px) calc(100vw - 64px), calc(100vw - 40px)" preload className="h-auto w-full" />
    </a>
    <a href={TELEGRAM_COMMUNITY_URL} target="_blank" rel="noopener noreferrer" className="mx-auto mt-9 inline-flex min-h-16 w-full max-w-sm items-center justify-center gap-3 rounded-full bg-[#c6f24b] px-8 text-lg font-bold text-[#12141c] transition-colors hover:bg-[#d4ff66] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">Join us on Telegram<ArrowUpRight aria-hidden className="size-5" /></a>
    <p className="mt-3 text-xs text-zinc-500">Free to join · @scro_aicg</p>
    <section aria-labelledby="creator-benefits" className="mt-14 border-t border-white/10 pt-8 text-left sm:mt-16">
      <h2 id="creator-benefits" className="text-lg font-semibold">What you’ll find inside</h2>
      <ul className="mt-6 grid gap-x-8 gap-y-7 sm:grid-cols-2">{benefits.map(({ icon: Icon, title, body }) => <li key={title} className="flex gap-3"><Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-[#c6f24b]" /><div><h3 className="text-sm font-semibold text-white">{title}</h3><p className="mt-1 text-sm leading-6 text-zinc-400">{body}</p></div></li>)}</ul>
    </section>
    <p className="mx-auto mt-10 max-w-lg text-xs leading-5 text-zinc-500">Credit offers are announced from time to time, not guaranteed on joining. Running AI generation in Scro may require credits.</p>
  </main>;
}
