"use client";

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SendCanvasAgentMessageInput } from '@/presentation/actions/canvas-agent';
import { CanvasAgentTurnQueue } from './canvas-agent-turn-queue';

// Recheck availability after undo/decision releases the shared workspace lock.
export function useCanvasAgentTurnQueue(
  run: (input: SendCanvasAgentMessageInput, onText: (text: string) => void) => Promise<boolean>,
  canStart: () => boolean,
) {
  const [queue] = useState(() => new CanvasAgentTurnQueue());
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  useEffect(() => {
    queue.configure(run, canStart);
    return () => queue.deactivate();
  }, [queue, run, canStart]);
  return { queue, ...snapshot, queueCount: snapshot.waiting.length };
}
