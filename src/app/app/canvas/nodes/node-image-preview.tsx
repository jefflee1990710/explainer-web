'use client';

import type { ImgHTMLAttributes } from 'react';
import { useNodeDisplay } from './node-display';

// Keep each card's existing height cap in standard mode.
export function NodeImagePreview({ alt, style, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const mode = useNodeDisplay();
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} alt={alt} loading="lazy" decoding="async"
    style={{ ...style, maxHeight: mode === 'compact' ? 84 : mode === 'expanded' ? 320 : style?.maxHeight }} />;
}
