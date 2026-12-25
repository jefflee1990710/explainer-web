import { ArrowUpRight, BookOpen, Gift, Layers, MessageSquareText, Send } from 'lucide-react';
import { TELEGRAM_COMMUNITY_URL } from '@/presentation/components/telegram-community-copy';

const benefits = [
  { icon: BookOpen, title: 'Free AI tutorials', body: 'Step-by-step guides for images, product visuals, animation and video.' },
  { icon: MessageSquareText, title: 'Prompts you can use', body: 'Copy, adapt and experiment with practical creative prompts.' },
  { icon: Layers, title: 'Resources & Canvas workflows', body: 'Discover sample assets and reusable workflows for your next idea.' },
  { icon: Gift, title: 'Occasional free credits', body: 'Watch for limited-time Scro credit offers. Eligibility and terms apply.' },
];

export function CreatorGroupInvite() {
  return <main lang="en" className="mx-auto max-w-3xl px-5 py-16 text-center sm:px-8 sm:py-24">
    <div className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-[#c6f24b]/30 bg-[#c6f24b]/10"><Send aria-hidden className="size-7 text-[#c6f24b]" /></div>
    <p className="mt-6 text-sm font-medium text-zinc-400">Scro Creator Community</p>
    <h1 className="mx-auto mt-4 max-w-2xl text-balance text-4xl font-bold leading-[1.12] tracking-tight sm:text-6xl">Your next idea<br />starts here.</h1>
    <p className="mx-auto mt-6 max-w-lg text-pretty text-base leading-7 text-zinc-300 sm:text-lg">Free tutorials, useful prompts and fresh AI resources.<br className="hidden sm:block" /> All in one Telegram community.</p>
    <a href={TELEGRAM_COMMUNITY_URL} target="_blank" rel="noopener noreferrer" className="mx-auto mt-9 inline-flex min-h-16 w-full max-w-sm items-center justify-center gap-3 rounded-full bg-[#c6f24b] px-8 text-lg font-bold text-[#12141c] transition-colors hover:bg-[#d4ff66] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">Join us on Telegram<ArrowUpRight aria-hidden className="size-5" /></a>
    <p className="mt-3 text-xs text-zinc-500">Free to join · @scro_aicg</p>
    <section aria-labelledby="creator-benefits" className="mt-14 border-t border-white/10 pt-8 text-left sm:mt-16">
      <h2 id="creator-benefits" className="text-lg font-semibold">What you’ll find inside</h2>
      <ul className="mt-6 grid gap-x-8 gap-y-7 sm:grid-cols-2">{benefits.map(({ icon: Icon, title, body }) => <li key={title} className="flex gap-3"><Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-[#c6f24b]" /><div><h3 className="text-sm font-semibold text-white">{title}</h3><p className="mt-1 text-sm leading-6 text-zinc-400">{body}</p></div></li>)}</ul>
    </section>
    <p className="mx-auto mt-10 max-w-lg text-xs leading-5 text-zinc-500">Credit offers are announced from time to time, not guaranteed on joining. Running AI generation in Scro may require credits.</p>
  </main>;
}
