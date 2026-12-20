'use server';

import { requireAppUser } from '@/service/auth';
import type { OutdatedInputs } from '@/service/canvas/core/upstream';
import { resolveCanvasWait } from '@/service/canvas/execution/flow/wait';

// The authenticated payer edits a reservation, never submits a second job.
export async function resolveCanvasWaitAction(input: {
  canvasId: string; flowRunId: string; nodeId: string; outdatedInputs?: OutdatedInputs;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireAppUser();
  return resolveCanvasWait({ ...input, clerkUserId: user.clerkUserId });
}
