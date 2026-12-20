'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CanvasGroup } from '@/model/canvas';
import { useAgentNavigation } from './agent/canvas-agent-navigation';
import type { NodeRow } from './node-navigator';

export function useNodeNavigator(canvasId: string, updateGroups: (change: (groups: CanvasGroup[]) => CanvasGroup[]) => void) {
  const navigation = useAgentNavigation();
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      setOpenId(canvasId);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [canvasId]);

  function focusRows(rows: NodeRow[]) {
    const ids = rows.map(row => row.id);
    const collapsed = new Set(rows.flatMap(row => row.group?.collapsed ? [row.group.id] : []));
    if (!collapsed.size) return navigation?.show(ids, true);
    updateGroups(groups => groups.map(group => collapsed.has(group.id) ? { ...group, collapsed: false } : group));
    // Let React Flow measure previously hidden cards before fitting the viewport.
    requestAnimationFrame(() => requestAnimationFrame(() => navigation?.show(ids, true)));
  }
  const openNavigator = useCallback(() => setOpenId(canvasId), [canvasId]);
  return { navigatorOpen: openId === canvasId, openNavigator, closeNavigator: () => setOpenId(null), focusRows };
}
