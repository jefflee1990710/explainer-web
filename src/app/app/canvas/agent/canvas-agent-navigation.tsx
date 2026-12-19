"use client";

import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useReactFlow, useReactFlowStoreApi } from "@xyflow/react";

type Navigation = { show: (ids: readonly string[], select: boolean) => void; leave: () => void };
const NavigationContext = createContext<Navigation | null>(null);
export const useAgentNavigation = () => useContext(NavigationContext);

// Only mount this bridge inside the workspace ReactFlowProvider. Hover never edits graph state.
export function CanvasAgentNavigationProvider({ children }: { children: ReactNode }) {
  const flow = useReactFlow();
  const store = useReactFlowStoreApi();
  const pinned = useRef(false);
  const glow = useRef<Animation[]>([]);
  const navigation = useMemo(() => {
    const clear = () => glow.current.splice(0).forEach(animation => animation.cancel());
    return {
      clear,
      leave: () => { if (!pinned.current) clear(); },
      show(ids: readonly string[], select: boolean) {
        clear();
        pinned.current = select;
        const state = store.optionsStore.getState();
        const wanted = new Set(ids);
        const targets = flow.getNodes().filter(node => wanted.has(node.id) && !node.hidden);
        if (!targets.length) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (select) {
          state.addSelectedNodes(targets.map(node => node.id));
          // React Flow uses pixels for numeric padding. Keep edge highlights in view.
          void flow.fitView({ nodes: targets, padding: 32, minZoom: 0.02, maxZoom: 1.15, duration: reduced ? 0 : 280 });
        }
        for (const node of targets) {
          const el = state.domNode?.querySelector(`.react-flow__node[data-id="${CSS.escape(node.id)}"]`);
          const outline = "3px solid #c6f24b";
          if (el?.animate) glow.current.push(el.animate([
            { outline, outlineOffset: "5px", offset: 0 },
            { outline, outlineOffset: "5px", offset: 0.75 },
            { outline: select && !reduced ? "3px solid transparent" : outline, outlineOffset: "5px" },
          ], { duration: select ? 2000 : 1, fill: select ? "none" : "forwards" }));
        }
      },
    };
  }, [flow, store]);
  useEffect(() => navigation.clear, [navigation]);
  return <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>;
}
