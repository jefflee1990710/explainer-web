'use client';

import { useEffect, useRef, useState, type VideoHTMLAttributes } from 'react';
import { useNodeDisplay } from './node-display';

// Keep playback position when panning away. Returning never starts playback.
export function NodeVideoPreview({ style, ...props }: VideoHTMLAttributes<HTMLVideoElement>) {
  const mode = useNodeDisplay();
  const ref = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && !video.paused) video.pause();
        setVisible(entry.isIntersecting);
      }
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);
  return <video {...props} ref={ref} preload={visible && mode !== 'compact' ? 'metadata' : 'none'}
    style={{ ...style, maxHeight: mode === 'compact' ? 84 : mode === 'expanded' ? 320 : style?.maxHeight }} />;
}
