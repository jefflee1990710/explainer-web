'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Ellipsis, Pencil, Workflow } from 'lucide-react';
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
    <button aria-label={`${isZh ? '更多操作' : 'More actions'}: ${project.title}`} aria-expanded={more} onClick={() => { setMore(!more); setEditing(false); }}
      className="absolute right-2 bottom-7 grid size-9 cursor-pointer place-items-center rounded-lg text-white/70 hover:bg-white/10"><Ellipsis className="size-5" /></button>
    </div>
    {more && <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-3 py-2 text-xs" onKeyDown={e => { if (e.key === 'Escape') { setMore(false); setEditing(false); } }}>
      {editing ? <form className="flex w-full gap-2" onSubmit={event => {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title')).trim();
        if (title) run(async () => {
          const result = await renameCanvasProjectAction(project.id, title);
          if (result.ok) setEditing(false);
          return result;
        });
      }}>
        <input autoFocus required name="title" aria-label={rename} defaultValue={project.title} className="h-9 min-w-0 flex-1 rounded-lg bg-black/30 px-2" />
        <button className="text-[#c6f24b]">{isZh ? '儲存' : 'Save'}</button>
      </form> : <button className="flex h-9 cursor-pointer items-center gap-2" onClick={() => setEditing(true)}><Pencil className="size-3.5" />{rename}</button>}
      {project.role !== 'editor' && <>
        <select aria-label={isZh ? '移動到資料夾' : 'Move to folder'} value={project.folderId ?? ''} className="h-9 min-w-0 flex-1 rounded-lg bg-[#10141c] px-2" onChange={e => {
          const folder = e.target.value;
          run(() => moveCanvasToFolderAction(project.id, folder || null));
        }}>
          <option value="">{unfiled}</option>
          {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select>
        <CanvasDeleteButton isZh={isZh} title={project.title} onConfirm={() => run(async () => ({ ok: (await deleteCanvasProjectAction(project.id)).deleted }))} />
      </>}
    </div>}
  </article>;
}
