'use client';

import { useEffect, useRef, useState, type VideoHTMLAttributes } from 'react';

// Keep playback position when panning away. Returning never starts playback.
export function NodeVideoPreview({ style, ...props }: VideoHTMLAttributes<HTMLVideoElement>) {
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
  return <video {...props} ref={ref} preload={visible ? 'metadata' : 'none'}
    style={{ ...style, maxHeight: 320 }} />;
}
