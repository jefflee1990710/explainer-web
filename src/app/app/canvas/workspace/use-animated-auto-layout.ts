"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { FlowNode } from "./canvas-graph-state";

// Animate actual positions so edges and group frames follow the moving cards.
export function useAnimatedAutoLayout({ canvasId, setNodes, onComplete }: {
  canvasId: string;
  setNodes: Dispatch<SetStateAction<FlowNode[]>>;
  onComplete: () => void;
}) {
  const frame = useRef<number | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setIsAnimating(false);
  }, [canvasId]);

  const animateLayout = useCallback((from: readonly FlowNode[], to: readonly FlowNode[]) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const starts = new Map(from.map(node => [node.id, node.position]));
    const targets = new Map(to.map(node => [node.id, node.position]));
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450;
    const started = performance.now();
    setIsAnimating(true);
    const tick = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setNodes(current => current.map(node => {
        const start = starts.get(node.id), target = targets.get(node.id);
        if (!start || !target) return node;
        return { ...node, position: {
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased,
        } };
      }));
      if (progress < 1) {
        frame.current = requestAnimationFrame(tick);
      } else {
        // Let React paint the final positions before saving and fitting the viewport.
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          setIsAnimating(false);
          onComplete();
        });
      }
    };
    frame.current = requestAnimationFrame(tick);
  }, [onComplete, setNodes]);

  return { animateLayout, isAnimating };
}
