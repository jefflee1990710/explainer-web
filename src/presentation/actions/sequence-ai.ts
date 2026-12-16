'use server';

import { requireAppUser } from '@/service/auth';
import { readOwnedCanvas } from '@/service/canvas/use-cases/graph-edit';
import { analyzeAudioBeats } from '@/service/canvas/execution/beat-analysis';
import type { SequenceEditPlan } from '@/service/canvas/core/sequence/edit-plan';
import { inspectionSamples } from '@/service/canvas-agent/inspect-output-media';
import { canvasAgentModel } from '@/service/canvas-agent/model';
import { createSequencePlanner, type SequenceEditInput } from '@/service/canvas-agent/sequence-ai';

// Share bounded media analysis across calls, but recheck membership on every request.
const plan = createSequencePlanner({ read: readOwnedCanvas, sample: inspectionSamples,
  beats: analyzeAudioBeats, model: canvasAgentModel, now: Date.now });

export async function planSequenceEdit(input: SequenceEditInput): Promise<{ plan: SequenceEditPlan } | { error: string }> {
  const user = await requireAppUser();
  return plan(user.clerkUserId, input);
}
