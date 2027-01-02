// Shared view state and styles for the 8-bit Explainer card and dialog.

import type { CanvasNode } from '@/model/canvas';
import { formatUsd } from '@/service/billing/usd';
import { childId, startKey, type PixelQuote, type PixelStep } from '@/service/canvas/core/pixel-explainer/graph';
import type { PixelDraft, PixelPlan } from '@/service/canvas/core/pixel-explainer/plan';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';

export const field = 'w-full rounded-lg border border-white/10 bg-[#0e121a] px-2 py-1.5 text-[11px] text-white/90 focus:border-[#c6f24b] focus:outline-none disabled:opacity-60';
export const primary = 'nodrag nopan flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-semibold text-[#12161f] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45';
export const secondary = 'nodrag nopan inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-white/85 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40';
export const price = (usd: number) => usd > 0 ? formatUsd(usd) : '';

export type PixelView = {
  draft: PixelDraft;
  step?: PixelStep;
  isZh: boolean;
  // Editing is locked while planning, running or read-only.
  locked: boolean;
  running: boolean;
  child: (key: string) => CanvasNode | undefined;
  edit: (plan: PixelPlan) => void;
  rerunQuote: (key: string) => PixelQuote | undefined;
  run: (rerun?: string) => void;
  measure: () => void;
  finalize: (key: string) => { usd: number; confirm: () => void } | undefined;
};

export const ratioCss = (ratio: string) => ratio.replace(':', ' / ');
export const totalSec = (step: PixelStep) => step.timings.reduce((n, t) => n + t.seconds, 0);

export function childLookup(draft: PixelDraft, step: PixelStep | undefined, nodes: readonly CanvasNode[]) {
  const prefix = draft.build?.prefix;
  // The synced copy already carries stale marks for edits that have not run yet.
  const live = new Set(nodes.map(n => n.id));
  const byId = new Map(prefix ? (step?.sync.nodes ?? nodes).filter(n => n.id.startsWith(`${prefix}-`) && live.has(n.id)).map(n => [n.id, n]) : []);
  return (key: string) => prefix ? byId.get(childId(prefix, key)) : undefined;
}

export type ShotImage = { node: CanvasNode; cell?: number; frame?: 'start' | 'end' };

// The outer shots show the real frames the video is built from; the middle ones crop the storyboard.
export function shotImage(view: Pick<PixelView, 'draft' | 'child'>, scene: number, shot: number): ShotImage | undefined {
  const { plan } = view.draft;
  const frame = shot === 0 ? 'start' : shot === plan.scenes[scene]!.shots.length - 1 ? 'end' : undefined;
  const real = frame && view.child(frame === 'start' ? startKey(plan, scene) : `s${scene + 1}-end`);
  const board = view.child(`s${scene + 1}-board`);
  if (real?.data.outputUrl && (!isOutputStale(real.data) || !board?.data.outputUrl || isOutputStale(board.data))) return { node: real, frame };
  if (board?.data.outputUrl) return { node: board, cell: shot };
  return real || board ? { node: (real || board)! } : undefined;
}

export function runLabel(view: PixelView) {
  const { step, isZh, draft } = view;
  const t = (en: string, zh: string) => isZh ? zh : en;
  if (!step) return t('Fill in every shot', '請填寫所有鏡頭');
  const started = (ids: string[]) => ids.some(id => step.sync.nodes.find(n => n.id === id)?.data.outputUrl);
  const label = step.stage === 'preview'
    ? draft.build && started(step.sync.preview) ? t('Update images & narration', '更新圖片及旁白') : t('Generate images & narration', '生成圖片及旁白')
    : step.quote.ids.every(id => id.endsWith('-final')) ? t('Render final cut', '合成成片')
    : started(step.sync.video) ? t('Update video', '更新影片') : t('Generate video', '生成影片');
  return [label, price(step.quote.usd) || t('Free', '免費')].join(' · ');
}
