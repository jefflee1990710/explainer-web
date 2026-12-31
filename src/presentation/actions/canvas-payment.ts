'use server';

import { getAuthSession } from '@/service/auth';
import { answerSurvey, recordPaymentStep } from '@/service/analytics/canvas-payment';

// Analytics is optional: never keep the user in a dialog when persistence fails.
export async function recordCanvasPaymentAction(event: string, input: unknown): Promise<boolean> {
  try {
    const session = await getAuthSession();
    return !!session && await recordPaymentStep(session.uid, event, input);
  } catch { return false; }
}

export async function answerCanvasSurveyAction(attemptId: string, reason: string): Promise<boolean> {
  try {
    const session = await getAuthSession();
    return !!session && await answerSurvey(session.uid, attemptId, reason);
  } catch { return false; }
}
