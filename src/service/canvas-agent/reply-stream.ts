import type { CanvasAgentStreamEvent } from '@/model/canvas-agent-stream';

// Coalesce draft text while preserving a terminal result even for very fast turns.
export function createCanvasAgentReplyStream<Result>(
  run: (onText: (text: string) => void, onProgress: (label: string) => void) => Promise<Result>,
): ReadableStream<CanvasAgentStreamEvent<Result>> {
  let cancelled = false;
  return new ReadableStream({
    start(controller) {
      let latest: string | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        timer = undefined;
        if (!cancelled && latest !== undefined) controller.enqueue({ type: 'text', text: latest });
        latest = undefined;
      };
      // The committed turn finishes even if its preview consumer disconnects.
      void run(text => {
        if (cancelled) return;
        latest = text;
        timer ??= setTimeout(flush, 40);
      }, label => {
        if (cancelled) return;
        if (timer) clearTimeout(timer);
        flush();
        controller.enqueue({ type: 'progress', label });
      }).then(result => {
        if (timer) clearTimeout(timer);
        flush();
        if (!cancelled) {
          controller.enqueue({ type: 'result', result });
          controller.close();
        }
      }, error => {
        if (timer) clearTimeout(timer);
        if (!cancelled) controller.error(error);
      });
    },
    cancel() { cancelled = true; },
  });
}
