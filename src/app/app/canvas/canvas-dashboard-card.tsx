'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Ellipsis, FolderInput, Pencil, Workflow } from 'lucide-react';
import { Popover } from 'radix-ui';
import type { CanvasFolderDto, CanvasProjectSummaryDto } from '@/model/canvas-dto';
import { deleteCanvasProjectAction, moveCanvasToFolderAction, renameCanvasProjectAction } from '@/presentation/actions/canvas';
import type { DashboardMutation } from './canvas-dashboard-folders';
import { canvasPageHref } from './canvas-href';
import { CanvasDeleteButton } from './canvas-delete-button';

export function CanvasDashboardCard({ project, folders, isZh, opened, run }: {
  project: CanvasProjectSummaryDto; folders: CanvasFolderDto[]; isZh: boolean; opened?: string; run: DashboardMutation;
}) {
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [broken, setBroken] = useState(false);
  const unfiled = isZh ? '未分類' : 'Unfiled';
  const location = project.role === 'editor' ? (isZh ? '與你分享' : 'Shared with you') : folders.find(f => f.id === project.folderId)?.name ?? unfiled;
  const date = opened ?? project.updatedAt;
  const rename = isZh ? '重新命名' : 'Rename';
  return <article className="relative min-w-0 self-start rounded-2xl border border-white/10 bg-white/[.035] transition-colors hover:border-white/25 focus-within:border-[#c6f24b]/60">
    <div className="relative">
    <Link prefetch={false} href={canvasPageHref(project.id)} className="block rounded-2xl p-2 pb-3">
      {project.thumbnailUrl && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img loading="lazy" src={project.thumbnailUrl} alt="" onError={() => setBroken(true)} className="aspect-video w-full rounded-xl bg-black/25 object-cover" />
      ) : <div className="grid aspect-video place-items-center rounded-xl bg-[#0c1017] bg-[radial-gradient(#ffffff18_1px,transparent_1px)] bg-size-[16px_16px] text-white/50">
        <Workflow className="size-9" strokeWidth={1.4} />
      </div>}
      <h2 title={project.title} className="mt-3 truncate pr-10 pl-2 text-sm font-semibold">{project.title}</h2>
      <div className="mt-1 flex gap-2 px-2 text-xs text-white/65">
        <span className="truncate">{location}</span><span aria-hidden>·</span>
        <time dateTime={date} suppressHydrationWarning className="shrink-0">
          {opened ? (isZh ? '開啟於 ' : 'Opened ') : (isZh ? '更新於 ' : 'Updated ')}
          {new Date(date).toLocaleString(isZh ? 'zh-TW' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </time>
      </div>
    </Link>
    <Popover.Root open={more} onOpenChange={open => { setMore(open); setEditing(false); }}>
      <Popover.Trigger aria-label={`${isZh ? '更多操作' : 'More actions'}: ${project.title}`}
        className="absolute right-2 bottom-7 grid size-9 cursor-pointer place-items-center rounded-lg text-white/70 hover:bg-white/10 data-[state=open]:bg-white/10"><Ellipsis className="size-5" /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={12} aria-label={isZh ? '畫布操作' : 'Canvas actions'}
          onEscapeKeyDown={event => {
            // Radix listens before the native confirmation dialog handles Escape.
            if (event.target instanceof Element && event.target.closest('dialog[open]')) {
              event.preventDefault();
              event.target.closest('dialog')?.requestClose();
            }
          }}
          className="z-50 grid w-56 max-w-[calc(100vw-24px)] gap-1 rounded-xl border border-white/15 bg-[#191e29] p-1.5 text-sm text-white shadow-2xl">
      {editing ? <form className="flex w-full gap-2" onSubmit={event => {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title')).trim();
        if (title) run(async () => {
          const result = await renameCanvasProjectAction(project.id, title);
          if (result.ok) setMore(false);
          return result;
        });
      }}>
        <input autoFocus required name="title" aria-label={rename} defaultValue={project.title} className="h-9 min-w-0 flex-1 rounded-lg bg-black/30 px-2" />
        <button className="text-[#c6f24b]">{isZh ? '儲存' : 'Save'}</button>
      </form> : <button className="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 hover:bg-white/10" onClick={() => setEditing(true)}><Pencil className="size-4" />{rename}</button>}
      {project.role !== 'editor' && <>
        <label className="flex items-center gap-2 rounded-lg px-3 hover:bg-white/10">
          <FolderInput className="size-4 shrink-0" />
          <select aria-label={isZh ? '移動到資料夾' : 'Move to folder'} value={project.folderId ?? ''} className="h-10 min-w-0 flex-1 cursor-pointer bg-transparent scheme-dark" onChange={e => {
            const folder = e.target.value;
            setMore(false);
            run(() => moveCanvasToFolderAction(project.id, folder || null));
          }}>
            <option value="">{unfiled}</option>
            {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </select>
        </label>
        <div className="border-t border-white/10 pt-1">
          <CanvasDeleteButton showLabel isZh={isZh} title={project.title} onConfirm={() => run(async () => ({ ok: (await deleteCanvasProjectAction(project.id)).deleted }))} />
        </div>
      </>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    </div>
  </article>;
}
