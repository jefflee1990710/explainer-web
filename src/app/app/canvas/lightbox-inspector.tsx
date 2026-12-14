"use client";

import { useEffect, useRef, useState } from 'react';
import type { CanvasLightboxItem } from './nodes/port-colors';
import { timecode } from './lightbox-analysis';
import type { ScanResult } from './lightbox-scan';

export function LightboxInspector({item, onSeek}: {
  item: CanvasLightboxItem;
  onSeek: (seconds: number) => void;
}) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult>();
  useEffect(() => () => active.current?.abort(), []);

  async function inspect() {
    if (active.current) {
      active.current.abort();
      active.current = null;
      setBusy(false);
      return;
    }
    if (result) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const { scanPreview } = await import('./lightbox-scan');
      const data = await scanPreview(item, controller.signal);
      if (!controller.signal.aborted) setResult(data);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error && reason.message.startsWith('File too large')
          ? reason.message : 'Cannot read this media locally. Check its format and cross-origin (CORS) access.');
      }
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  const image = item.kind === 'image';
  return (
    <section className="max-h-[30vh] min-h-0 shrink-0 overflow-y-auto border-t border-white/10 px-4 py-2 text-xs text-white/70">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-1 font-medium text-white hover:bg-white/15" onClick={inspect}>
          {busy ? 'Cancel' : result ? 'Hide results' : image ? 'Extract palette' : 'Run local checks'}
        </button>
        <span role="status">{busy ? 'Analyzing locally…' : result ? 'Local results' : image ? 'On device · 16 MiB max' : 'On device · 64 MiB · 5 min max'}</span>
      </div>
      {error && <p role="alert" className="mt-2 text-amber-300">{error}</p>}
      {result && <div className="mt-2 flex max-w-xl flex-wrap gap-2">
        {result.colors.map(color => <span key={color} className="inline-flex select-text items-center gap-1 font-mono text-white">
          <span className="size-5 rounded border border-white/25" style={{backgroundColor: color}} />{color}
        </span>)}
        {result.notes.map(note => <p className="w-full" key={note}>{note}</p>)}
        {result.findings.map(({label,start,end}, index) => (
          <button key={index} type="button" onClick={() => onSeek(start)} className="cursor-pointer rounded-md bg-white/5 px-2 py-1 text-white hover:bg-white/15">
            <span className="font-mono text-[#c6f24b]">{timecode(start)}{end !== undefined && `–${timecode(end)}`}</span> {label}
          </button>
        ))}
      </div>}
    </section>
  );
}
