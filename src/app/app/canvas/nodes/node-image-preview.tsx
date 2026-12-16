'use client';

import type { ImgHTMLAttributes } from 'react';

export function NodeImagePreview({ alt, style, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} alt={alt} loading="lazy" decoding="async"
    style={{ ...style, maxHeight: 320 }} />;
}
