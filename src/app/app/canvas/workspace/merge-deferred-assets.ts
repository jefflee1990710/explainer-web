import type { CanvasLibraryAssetsResult } from '@/model/canvas-dto';

// Keep characters added during the request and references outside the latest 50.
export function mergeDeferredAssets(current: CanvasLibraryAssetsResult, library: CanvasLibraryAssetsResult) {
  function merge<T extends { id: string }>(local: T[], fetched: T[]) {
    const ids = new Set(local.map(item => item.id));
    return [...local, ...fetched.filter(item => !ids.has(item.id))];
  }
  return {
    ...library,
    characters: merge(current.characters, library.characters),
    characterOptions: merge(current.characterOptions, library.characterOptions),
  };
}
