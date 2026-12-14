import type { CanvasNode, CanvasNodeData } from '@/model/canvas';

export const DIRECTOR_ERROR = 'Director creation, planning and execution are not available to the assistant. Build ordinary nodes or edit existing clips with update_director_clips.';

// Reject legacy one-node aliases even if their planner flags are missing.
export function isPlanningModel(id?: string): boolean {
  return id === 'scro:explainer' || id === 'scro:talking-head';
}

export function isDirectorModel(id?: string): boolean {
  return isPlanningModel(id) || id === 'scro:swap' || id === 'scro:teleport';
}

const flags = ['plannerMode', 'directorMode', 'replanRequested'] as const;
export function hasDirectorIntent(data: CanvasNodeData): boolean {
  return isDirectorModel(data.modelId) || flags.some(key => data.toolParams?.[key] === true);
}

// Compare identities, not counts: deletion must never buy a new Director slot.
export function assertNoNewDirectors(base: readonly CanvasNode[], next: readonly CanvasNode[]): void {
  const existing = new Map(base.map(node => [node.id, node]));
  for (const node of next) {
    const before = existing.get(node.id);
    existing.delete(node.id);
    if (!hasDirectorIntent(node.data)) continue;
    if (!before || before.type !== node.type || before.data.modelId !== node.data.modelId ||
        flags.some(key => node.data.toolParams?.[key] === true && before.data.toolParams?.[key] !== true)) {
      throw new Error(DIRECTOR_ERROR);
    }
  }
}
