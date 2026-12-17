import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { getAuthSession } from '@/service/auth';
import { LOCALE_STORAGE_KEY } from '@/util/i18n';
import { publicGraph, readPublicCanvas } from '@/service/canvas/sharing/public';
import { revisionViewFromGraph } from '@/service/canvas/history/reconstruct';
import { CanvasHistoryPreviewCanvas } from '@/app/app/canvas/canvas-history-preview-canvas';
import { canvasPageHref } from '@/app/app/canvas/canvas-href';
import { CopyCanvasButton } from './copy-canvas-button';

export const metadata: Metadata = { title: 'Scro · Shared canvas', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PublicCanvasPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [project, session, jar] = await Promise.all([readPublicCanvas(token), getAuthSession(), cookies()]);
  if (!project) notFound();
  const locale = jar.get(LOCALE_STORAGE_KEY)?.value || 'en';
  const isZh = locale.startsWith('zh');
  const graph = publicGraph(project, 'view');
  // Read-only cards cannot toggle collapsed groups, so reveal their contents here.
  const view = revisionViewFromGraph(1, 1, graph);
  for (const group of view.groups) group.collapsed = false;
  return <main className="flex h-dvh flex-col bg-[#0b0e14] text-white">
    <header className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-[#10141c] px-4 py-3 text-xs">
      <span className="text-base font-bold text-[#c6f24b]">Scro</span>
      <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{graph.title}</h1>
      <span className="rounded-md bg-white/5 px-2 py-1 text-white/65">{isZh ? '唯讀' : 'View only'}</span>
      {session?.uid === project.clerkUserId
        ? <a className="rounded-lg bg-[#c6f24b] px-3 py-2 font-bold text-black" href={canvasPageHref(project._id.toHexString())}>{isZh ? '開啟原畫布' : 'Open original'}</a>
        : <CopyCanvasButton token={token} signedIn={!!session} isZh={isZh} />}
    </header>
    <div className="min-h-0 flex-1">
      <CanvasHistoryPreviewCanvas view={view} locale={locale} emptyLabel={isZh ? '這個畫布尚無節點' : 'This canvas is empty'} />
    </div>
  </main>;
}
