'use client';

import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Play, Workflow } from 'lucide-react';
import { upstreamRerunIds } from '@/service/canvas/core/upstream';
import { CanvasNodeActionsContext } from './port-colors';

// Keep the original button as the single-node shortcut, including its input checks.
export function ModelNodeRunMenu({ id, isZh, disabled, singleDisabled, onRun, children }: {
  singleDisabled?: boolean;
  id: string; isZh: boolean; disabled: boolean; onRun: () => void; children: ReactNode;
}) {
  const {nodes, edges, outdatedNodes, onRunUpstream} = useContext(CanvasNodeActionsContext) ?? {};
  const count = useMemo(() => !disabled && nodes && edges && outdatedNodes?.size && onRunUpstream
    ? upstreamRerunIds(nodes, edges, id, outdatedNodes).length - 1 : 0,
    [disabled, nodes, edges, id, outdatedNodes, onRunUpstream]);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const visible = open && count > 0;
  useEffect(() => {
    if (!visible) return;
    const menu = panel.current!;
    // Top layer avoids clipping by zoomed React Flow cards, without breaking tab order.
    menu.showPopover?.();
    const position = () => {
      const rect = anchor.current!.getBoundingClientRect();
      const width = Math.min(window.innerWidth - 16, Math.max(270, rect.width));
      menu.style.width = `${width}px`;
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
      menu.style.top = `${rect.bottom + menu.offsetHeight <= window.innerHeight ? rect.bottom : rect.top - menu.offsetHeight}px`;
    };
    position();
    const dismiss = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', position);
    };
  }, [visible]);
  if (count < 1 || !onRunUpstream) return children;
  const item = 'flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-white/10 focus-visible:bg-white/10';
  return <div ref={anchor} className="nodrag nopan flex gap-1" onMouseEnter={() => setOpen(true)}
    onMouseLeave={() => { if (!anchor.current?.contains(document.activeElement)) setOpen(false); }}
    onFocus={event => { if (event.target === anchor.current?.firstElementChild) setOpen(true); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        anchor.current?.querySelector('button')?.focus();
        setOpen(false);
      }
    }}>
    {children}
    <button type="button" aria-expanded={visible} aria-controls={visible ? panelId : undefined}
      aria-label={isZh ? '執行選項' : 'Run options'} onClick={() => setOpen(true)}
      className="grid min-w-9 cursor-pointer place-items-center rounded-[10px] bg-white/10 text-[#c6f24b] hover:bg-white/15">
      <ChevronDown size={16} />
    </button>
    {visible && <div ref={panel} id={panelId} popover="manual" role="group" aria-label={isZh ? '執行選項' : 'Run options'}
      className="nodrag nopan nowheel fixed inset-auto m-0 rounded-xl border border-white/15 bg-[#10141c] p-1 text-xs font-semibold text-white shadow-xl">
      <button type="button" disabled={singleDisabled} className={`${item} disabled:opacity-40`} onClick={() => { setOpen(false); onRun(); }}>
        <Play size={14} />{isZh ? '只執行此節點' : 'Run this node only'}
      </button>
      <button type="button" className={`${item} text-[#c6f24b]`} onClick={() => { setOpen(false); onRunUpstream(id); }}>
        <Workflow size={14} />{isZh ? `連同過期上游執行 (${count})` : `Run with outdated upstream (${count})`}
      </button>
    </div>}
  </div>;
}
