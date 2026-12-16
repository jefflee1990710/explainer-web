"use client";

import { useCallback, useState } from 'react';
import type { SendCanvasAgentMessageInput, SendCanvasAgentMessageResult } from '@/presentation/actions/canvas-agent';
import { stopCanvasAgentTurnAction } from '@/presentation/actions/canvas-agent-stop';

type Activity = {
  turnId: string;
  startedAt: number;
  labels: string[];
  finishedAt?: number;
  stopping?: boolean;
  stopped?: boolean;
  stopFailed?: boolean;
};

type Send = (input: SendCanvasAgentMessageInput, text: (text: string) => void, progress: (label: string) => void) => Promise<SendCanvasAgentMessageResult>;

export function useAgentActivity(canvasId: string, send: Send) {
  const [activity, setActivity] = useState<Activity>();
  const [completed, setCompleted] = useState(new Map<string, Activity>());
  const attempt = useCallback(async (input: SendCanvasAgentMessageInput, onText: (text: string) => void) => {
    // Retries reuse the immutable draft but must never inherit an earlier Stop.
    const turnId = crypto.randomUUID();
    const startedAt = Date.now();
    let labels: string[] = [];
    let stopped = false;
    let replyId: string | undefined;
    setActivity({ turnId, startedAt, labels });
    try {
      const result = await send({ ...input, turnId }, onText, label => {
        const next = labels = [...labels, label];
        setActivity(prev => prev?.turnId === turnId && !prev.finishedAt ? { ...prev, labels: next } : prev);
      });
      if (result.ok) replyId = result.reply.id;
      else stopped = 'stopped' in result && result.stopped === true;
      return result;
    } finally {
      const record = { turnId, startedAt, labels, finishedAt: Date.now(), stopped };
      const id = replyId;
      if (id) setCompleted(prev => new Map(prev).set(id, record));
      setActivity(id ? undefined : record);
    }
  }, [send]);

  async function stop() {
    if (!activity || activity.finishedAt || activity.stopping) return;
    const { turnId } = activity;
    setActivity({ ...activity, stopping: true, stopFailed: false });
    // Only the stream's terminal result can tell us whether the turn committed.
    const result = await stopCanvasAgentTurnAction(canvasId, turnId).catch(() => ({ ok: false }));
    if (!result.ok) setActivity(prev => prev?.turnId === turnId && !prev.finishedAt
      ? { ...prev, stopping: false, stopFailed: true } : prev);
  }

  function resetActivity() {
    setCompleted(new Map());
    setActivity(undefined);
  }
  return { attempt, activity, completed, stop, resetActivity };
}
