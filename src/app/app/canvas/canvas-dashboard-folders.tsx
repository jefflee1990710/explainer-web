'use client';

import { Folder, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { CanvasFolderDto } from '@/model/canvas-dto';
import { createCanvasFolderAction, deleteCanvasFolderAction, renameCanvasFolderAction } from '@/presentation/actions/canvas';
import { CANVAS_FOLDER_NAME_MAX } from '@/service/canvas/core/folder-library';

export type DashboardMutation = (action: () => Promise<{ ok: boolean }>) => void;

export function CanvasDashboardFolders({ folders, isZh, selection, select, run }: {
  folders: CanvasFolderDto[]; isZh: boolean; selection: string; select: (id: string) => void; run: DashboardMutation;
}) {
  const [editing, setEditing] = useState<string>();
  const input = (folder?: CanvasFolderDto) => (
    <form key={folder?.id ?? 'new'} onSubmit={event => {
      event.preventDefault();
      const name = String(new FormData(event.currentTarget).get('name')).trim();
      if (!name) return;
      run(async () => {
        const result = folder ? await renameCanvasFolderAction(folder.id, name) : await createCanvasFolderAction(name);
        if (result.ok) setEditing(undefined);
        return result;
      });
    }}>
      <input autoFocus required maxLength={CANVAS_FOLDER_NAME_MAX} name="name" defaultValue={folder?.name}
        placeholder={isZh ? '資料夾名稱' : 'Folder name'} aria-label={isZh ? '資料夾名稱' : 'Folder name'}
        onKeyDown={e => { if (e.key === 'Escape') setEditing(undefined); }}
        className="h-10 w-full rounded-lg border border-white/20 bg-black/20 px-3 text-sm" />
      <div className="flex justify-end gap-4 px-2 py-2 text-xs">
        <button type="button" onClick={() => setEditing(undefined)}>{isZh ? '取消' : 'Cancel'}</button>
        <button className="text-[#c6f24b]">{isZh ? '儲存' : 'Save'}</button>
      </div>
    </form>
  );
  return <div>
    <div className="mb-1 flex items-center justify-between pl-3 text-white/60">
      <h2 className="text-xs font-semibold tracking-wider uppercase">{isZh ? '資料夾' : 'Folders'}</h2>
      <button title={isZh ? '新增資料夾' : 'New folder'} onClick={() => setEditing('new')} className="grid size-9 cursor-pointer place-items-center rounded-lg hover:bg-white/10 hover:text-white">
        <FolderPlus className="size-4" />
      </button>
    </div>
    {editing === 'new' && input()}
    {folders.map(folder => editing === folder.id ? input(folder) : (
      <div key={folder.id} className="group relative">
        <button aria-current={selection === folder.id ? 'page' : undefined} onClick={() => select(folder.id)} title={folder.name}
          className="flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl bg-transparent px-3 pr-16 text-left text-sm font-medium text-white/75 transition-colors hover:bg-white/5 aria-[current=page]:bg-[#c6f24b]/15 aria-[current=page]:text-[#c6f24b]">
          <Folder className="size-4 shrink-0" /><span className="truncate">{folder.name}</span>
        </button>
        <div className="absolute inset-y-0 right-0 flex items-center text-white/60 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
          <button title={isZh ? '重新命名' : 'Rename'} onClick={() => setEditing(folder.id)} className="grid size-8 cursor-pointer place-items-center hover:text-white"><Pencil className="size-3.5" /></button>
          <button title={isZh ? '刪除資料夾' : 'Delete folder'} className="grid size-8 cursor-pointer place-items-center hover:text-rose-300" onClick={() => {
            if (!window.confirm(isZh ? `刪除「${folder.name}」？裡面的畫布會回到未分類。` : `Delete “${folder.name}”? Its canvases move to Unfiled.`)) return;
            run(async () => {
              const result = await deleteCanvasFolderAction(folder.id);
              if (result.ok && selection === folder.id) select('unfiled');
              return result;
            });
          }}><Trash2 className="size-3.5" /></button>
        </div>
      </div>
    ))}
  </div>;
}
