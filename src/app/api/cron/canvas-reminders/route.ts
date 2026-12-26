import { isCronAuthorized } from '@/service/generation/cron-auth';
import { sendCanvasReminders } from '@/service/notify/canvas-reminder';

// Keep SMTP latency separate from job polling.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return new Response('Unauthorized', { status: 401 });
  return Response.json({ sent: await sendCanvasReminders() });
}
