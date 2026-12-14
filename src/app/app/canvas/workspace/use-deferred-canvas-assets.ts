"use client";

import { useEffect, useState } from 'react';
import type { CanvasLibraryAssetsResult } from '@/model/canvas-dto';
import { loadCanvasAssetsAction } from '@/presentation/actions/canvas-workspace';
import { mergeDeferredAssets } from './merge-deferred-assets';

export function useDeferredCanvasAssets(initialAssets: CanvasLibraryAssetsResult) {
  const [assets, setAssets] = useState(initialAssets);
  useEffect(() => {
    let disposed = false;
    async function load(retry: boolean) {
      try {
        const library = await loadCanvasAssetsAction();
        if (!disposed) setAssets(current => mergeDeferredAssets(current, library));
      } catch (error) {
        if (disposed) return;
        if (retry) timer = window.setTimeout(() => void load(false), 1500);
        else console.warn('Canvas library unavailable', error);
      }
    }
    // Let the graph mount first and cancel the development StrictMode remount.
    let timer = window.setTimeout(() => void load(true), 0);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, []);
  return [assets, setAssets] as const;
}
