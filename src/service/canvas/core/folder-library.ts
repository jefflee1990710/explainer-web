// Pure canvas-library helpers. Safe to import from client components; no database or Node APIs.

import type { CanvasLibrarySelection } from "@/model/canvas-dto";

export const CANVAS_FOLDER_NAME_MAX = 80;

export function normalizeCanvasFolderName(raw: string): string {
  return raw.trim().slice(0, CANVAS_FOLDER_NAME_MAX);
}

// "all" keeps every canvas; "unfiled" keeps canvases with no folder; a folder id keeps that folder.
export function canvasesInFolder<T extends { folderId?: string }>(
  projects: readonly T[],
  selection: CanvasLibrarySelection,
): T[] {
  if (selection === "all") return [...projects];
  if (selection === "unfiled") return projects.filter((project) => !project.folderId);
  return projects.filter((project) => project.folderId === selection);
}

export function dashboardCanvases<T extends { id: string; title: string; folderId?: string }>(
  projects: readonly T[], selection: string, opened: Record<string, string>, query: string,
): T[] {
  // Start with current memberships, not historical IDs that may have lost access.
  const list = selection === 'recent'
    ? projects.filter(p => opened[p.id]).sort((a, b) => opened[b.id].localeCompare(opened[a.id]))
    : canvasesInFolder(projects, selection);
  const search = query.trim().toLowerCase();
  return search ? list.filter(p => p.title.toLowerCase().includes(search)) : list;
}
