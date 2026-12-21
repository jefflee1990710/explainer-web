'use client';

import { CanvasResourceResults } from './canvas-resource-results';
import type { GalleryProps } from './use-canvas-resources';

export function CanvasResourceGallery({ kind, query, isZh }: GalleryProps) {
  // Reset pagination and close previews when switching dashboard filters.
  const search = query.trim().slice(0, 200);
  return <CanvasResourceResults key={`${kind}:${search}`} kind={kind} query={search} isZh={isZh} />;
}
