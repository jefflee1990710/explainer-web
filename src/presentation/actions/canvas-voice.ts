'use server';

import { requireAppUser } from '@/service/auth';
import { cloneCanvasVoice } from '@/service/canvas/use-cases/clone-voice';

export async function cloneCanvasVoiceAction(form: FormData) {
  try {
    const user = await requireAppUser();
    return { ok: true as const, ...await cloneCanvasVoice(user.clerkUserId, form) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : '無法建立聲音複製' };
  }
}
