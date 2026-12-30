import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, LoaderCircle } from 'lucide-react';
import type { DashboardEntry } from './dashboard-creation';
import type { CanvasStarterTemplate } from '@/service/canvas/core/templates';

export type DashboardStarter = CanvasStarterTemplate & { usd: number };

export function CanvasDashboardStarters({ cards, isZh, empty, verifyWelcome, creating, create }: {
  cards: DashboardStarter[];
  isZh: boolean;
  empty: boolean;
  verifyWelcome: boolean;
  creating: DashboardEntry | null;
  create: (entry: DashboardEntry) => void;
}) {
  const lang = isZh ? 'zh-Hant' : 'en';
  return <section className="mb-7 border-b border-white/10 pb-6">
    <div className="mb-3 flex flex-nowrap items-center gap-3 overflow-x-auto">
      <h2 className="font-semibold">{isZh ? '從範本開始' : 'Start with a template'}</h2>
      {(empty || verifyWelcome) && <Link href="/free-trial#claim" className="rounded-full bg-[#c6f24b] px-4 py-2 text-sm font-semibold text-[#12141c] hover:brightness-105">
        {verifyWelcome ? (isZh ? '驗證電郵即送 US$1' : 'Verify your email for $1') : (isZh ? '領取 US$1 免費額度 · 無到期日' : 'Claim $1 free credit · no expiry')} →
      </Link>}
    </div>
    {/* One row of fixed-width cards; swipe or drag sideways to see the rest. */}
    <div className="flex gap-3 overflow-x-auto pb-1">
      {cards.map(card => <button key={card.id} type="button" disabled={creating !== null} aria-busy={creating === card.id}
        onClick={() => create(card.id)}
        className="flex w-[220px] shrink-0 cursor-pointer flex-col gap-2 overflow-hidden rounded-2xl border border-white/10 bg-[#141925] px-4 pb-4 text-left enabled:hover:border-[#c6f24b]/60 disabled:cursor-wait disabled:opacity-60 aria-busy:border-[#c6f24b] aria-busy:opacity-100">
        <span className="relative -mx-4 mb-2 aspect-video">
          <Image src={`/canvas-starter-${card.id}.webp`} alt="" width={768} height={432} unoptimized className="h-full w-full object-cover" />
          {card.id === 'first-video' && <span className="absolute left-3 top-3 rounded-full bg-[#12141c]/90 px-2.5 py-1 text-xs font-semibold text-[#c6f24b]">{isZh ? '新手推薦 · 先試這個' : 'New here? Start with this one'}</span>}
          {creating === card.id && <span role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-black/70 text-sm font-semibold">
            <LoaderCircle aria-hidden className="size-5 animate-spin" />{isZh ? '建立中…' : 'Creating…'}
          </span>}
        </span>
        <span className="flex items-center justify-between gap-2 text-sm font-semibold">{card.name[lang]}<ArrowUpRight aria-hidden className="size-4 shrink-0" /></span>
        <span className="grow text-xs leading-5 text-white/70">{card.description[lang]}</span>
        <span className="flex flex-wrap items-center gap-2 text-xs tabular-nums">{isZh ? '預估' : 'Est.'} ${card.usd.toFixed(3)}
          {card.usd <= 1 && <span className="rounded-full bg-[#c6f24b]/10 px-2 py-1 text-[#c6f24b]">{isZh ? '$1 以內' : 'Fits $1'}</span>}
        </span>
      </button>)}
    </div>
    <p className="mt-3 text-xs text-white/60">{isZh ? '開啟範本不收費。估價以預設設定執行一次計算，虛擬人按實際音訊長度計費。' : 'Free to open. Estimates cover one run at default settings. Avatar cost depends on actual audio length.'}</p>
  </section>;
}
