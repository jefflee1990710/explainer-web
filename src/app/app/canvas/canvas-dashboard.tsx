'use client';

import { useLayoutEffect, useRef, useState, useTransition } from 'react';
import { createOnce, type DashboardEntry } from './dashboard-creation';
import { useRouter } from 'next/navigation';
import { Clock3, Folder, FolderOpen, ImageIcon, Images, LayoutGrid, LoaderCircle, Menu, Music2, Plus, Search, Video } from 'lucide-react';
import { toast, Toaster } from 'sonner';
import { CanvasPendingInvitations } from './canvas-pending-invitations';
import type { CanvasFolderDto, CanvasProjectSummaryDto } from '@/model/canvas-dto';
import { createCanvasProjectAction, createCanvasStarterAction } from '@/presentation/actions/canvas';
import { dashboardCanvases } from '@/service/canvas/core/folder-library';
import { canvasPageHref } from './canvas-href';
import { CanvasImportButton } from './canvas-import-button';
import { CanvasDashboardFolders } from './canvas-dashboard-folders';
import { CanvasDashboardCard } from './canvas-dashboard-card';
import { CanvasResourceGallery } from './canvas-resource-gallery';

type Props = {
  locale: string;
  projects: CanvasProjectSummaryDto[];
  folders: CanvasFolderDto[];
  opened: Record<string, string>;
};

import { CanvasDashboardStarters, type DashboardStarter } from './canvas-dashboard-starters';

export function CanvasDashboard({ locale, projects, folders, opened, cards, empty, verifyWelcome }: Props & { cards: DashboardStarter[]; empty: boolean; verifyWelcome: boolean }) {
  const isZh = locale.startsWith('zh');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selection, setSelection] = useState('recent');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const views = [
    { id: 'recent', label: isZh ? '最近開啟' : 'Recently opened', icon: Clock3 },
    { id: 'all', label: isZh ? '全部畫布' : 'All canvases', icon: LayoutGrid },
    { id: 'unfiled', label: isZh ? '未分類' : 'Unfiled', icon: Folder },
  ];
  const resources = [
    { id: 'resources', kind: 'all', label: isZh ? '全部素材' : 'All resources', icon: Images },
    { id: 'image', kind: 'image', label: isZh ? '圖片' : 'Images', icon: ImageIcon },
    { id: 'video', kind: 'video', label: isZh ? '影片' : 'Videos', icon: Video },
    { id: 'audio', kind: 'audio', label: isZh ? '音訊' : 'Audio', icon: Music2 },
  ] as const;
  const resource = resources.find(item => item.id === selection);
  const folder = folders.find(item => item.id === selection);
  const title = resource?.label ?? folder?.name ?? views.find(item => item.id === selection)?.label;
  const firstVisit = selection === 'recent' && !Object.keys(opened).length && projects.length > 0;
  const visible = resource ? [] : dashboardCanvases(projects, firstVisit ? 'all' : selection, opened, query);
  const open = (id: string) => router.push(canvasPageHref(id));
  function select(id: string) {
    setSelection(id);
    setQuery('');
    setExpanded(false);
  }
  function run(action: () => Promise<{ ok: boolean }>) {
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) throw new Error();
        router.refresh();
      } catch {
        toast.error(isZh ? '操作失敗，請再試一次。' : 'Could not save changes. Please try again.');
      }
    });
  }
  const creationLock = useRef(false);
  const [creating, setCreating] = useState<DashboardEntry | null>(null);
  useLayoutEffect(() => {
    // Also re-enable a dashboard restored by Back or a cancelled transition.
    if (creating === null) creationLock.current = false;
  }, [creating]);
  function create(entry: DashboardEntry) {
    void createOnce(creationLock, entry, setCreating, async () => {
      if (entry !== 'blank') return createCanvasStarterAction(entry);
      const { project } = await createCanvasProjectAction({ title: isZh ? '未命名畫布' : 'Untitled Canvas', folderId: folder?.id });
      return project.id;
    }, id => startTransition(() => {
      open(id);
      setCreating(null);
    })).catch(() => toast.error(isZh ? '無法新增畫布，請再試一次。' : 'Could not create canvas. Please try again.'));
  }
  const navItem = ({ id, label, icon: Icon }: typeof views[number]) => (
    <button key={id} onClick={() => select(id)} aria-current={selection === id ? 'page' : undefined}
      className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium text-white/75 hover:bg-white/5 aria-[current=page]:bg-[#c6f24b]/15 aria-[current=page]:text-[#c6f24b]">
      <Icon className="size-4" aria-hidden />{label}
    </button>
  );
  return <>
    <Toaster theme="dark" />
    <CanvasPendingInvitations isZh={isZh} />
    <div className="flex min-h-0 flex-1 flex-col bg-[#10141c] text-white md:flex-row">
    <button aria-expanded={expanded} aria-controls="canvas-nav" onClick={() => setExpanded(!expanded)}
      className="flex h-12 shrink-0 items-center gap-3 border-b border-white/10 px-4 text-sm md:hidden">
      <Menu className="size-4" />{isZh ? '專案與素材' : 'Projects & resources'}
    </button>
    <nav id="canvas-nav" aria-label={isZh ? '專案與素材' : 'Projects & resources'}
      className={`${expanded ? 'block' : 'hidden'} max-h-[55dvh] shrink-0 space-y-6 overflow-y-auto border-b border-white/10 bg-[#0c1017] px-3 py-5 md:block md:max-h-none md:w-60 md:border-r md:border-b-0 lg:w-64`}>
      <div className="space-y-1">
        <h2 className="mb-3 px-3 text-base font-semibold">{isZh ? '專案' : 'Projects'}</h2>
        {views.map(navItem)}
      </div>
      <CanvasDashboardFolders {...{ folders, isZh, selection, select, run }} />
      <div className="space-y-1">
        <h2 className="mb-2 px-3 text-xs font-semibold tracking-wider text-white/60 uppercase">{isZh ? '生成素材' : 'Generated resources'}</h2>
        {resources.map(navItem)}
      </div>
    </nav>
    <section aria-busy={pending} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8" key={selection}>
      <header className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 basis-full truncate text-xl font-semibold tracking-tight lg:flex-1 lg:text-2xl">{title}</h1>
        <label className="flex h-10 min-w-0 basis-full items-center gap-2 rounded-xl border border-white/15 bg-black/20 px-3 focus-within:border-[#c6f24b] sm:basis-56">
          <Search aria-hidden className="size-4 shrink-0 text-white/60" />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label={isZh ? '搜尋' : 'Search'}
            placeholder={resource ? (isZh ? '搜尋素材' : 'Search resources') : (isZh ? '搜尋畫布' : 'Search canvases')}
            className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-white/50 focus:outline-none" />
        </label>
        {!resource && <CanvasImportButton isZh={isZh} folderId={folder?.id} onOpen={open} />}
        <button type="button" onClick={() => create('blank')} disabled={pending || creating !== null} aria-busy={creating === 'blank'} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#c6f24b] px-4 text-sm font-semibold text-[#10141c] hover:brightness-105 disabled:opacity-60">
          {creating === 'blank' ? <><LoaderCircle aria-hidden className="size-4 animate-spin" /><span role="status">{isZh ? '建立中…' : 'Creating…'}</span></> : <><Plus className="size-4" />{isZh ? '新增畫布' : 'New canvas'}</>}
        </button>
      </header>
      {selection === 'recent' && !query.trim() && <CanvasDashboardStarters creating={creating} create={create} cards={cards} empty={empty} verifyWelcome={verifyWelcome} isZh={isZh} />}
      {resource ? <CanvasResourceGallery kind={resource.kind} query={query} isZh={isZh} /> : <>
        {firstVisit && <p className="mb-5 text-sm text-white/65">{isZh ? '開啟畫布後，這裡會顯示最近使用的專案。' : 'Open a canvas to start your recent list.'}</p>}
        {firstVisit && <h2 className="mb-3 font-semibold">{views[1].label}</h2>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-5">
          {visible.map(project => (
            <CanvasDashboardCard key={project.id} {...{ project, folders, isZh, run }} opened={opened[project.id]} />
          ))}
        </div>
        {!visible.length && (
          <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-white/15 text-center text-sm text-white/65">
            <div><FolderOpen className="mx-auto mb-3 size-8" />
              {query.trim() ? (isZh ? '找不到符合的畫布' : 'No matching canvases') : (isZh ? '這裡還沒有畫布' : 'No canvases here yet')}
            </div>
          </div>
        )}
      </>}
    </section>
    </div>
  </>;
}
