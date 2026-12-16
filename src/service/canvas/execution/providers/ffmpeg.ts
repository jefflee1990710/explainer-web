// $0.00 Vast.ai Worker FFmpeg nodes (`ffmpeg:*`): queued as a `canvas_ffmpeg` worker task.
// The worker settles success itself; polling only notices a failed worker task.

import { layoutIssue } from '@/service/canvas/catalog/ffmpeg-layout-model';
import { settleFailedJob } from "@/service/canvas/execution/jobs/settle";
import { detectScenes } from '../ffmpeg-scene';
import { completedResult, runningResult } from "@/service/canvas/execution/providers/shared";
import type { CanvasProviderAdapter } from "@/service/canvas/execution/providers/types";
import { providerFailureText } from "@/service/generation/provider-error";

export const ffmpegProvider: CanvasProviderAdapter = {
  provider: "ffmpeg",
  presetFromCatalog: true,
  validateInputs(spec, node, inputs) {
    const reason = spec.id === 'ffmpeg:layout' && layoutIssue(node.data.toolParams ?? {}, inputs.videos.length);
    return reason ? { ok: false, reason } : { ok: true };
  },
  dispatch: async (ctx) => {
    // Scene detection produces text immediately, outside the worker's media pipeline.
    if (ctx.spec.id === 'ffmpeg:scene-detect') {
      if (!ctx.inputs.video) throw new Error('切鏡偵測需要影片');
      const text = await detectScenes(ctx.inputs.video, ctx.node.data.toolParams ?? {});
      const outputUrl = await ctx.resolved.persistText(text, `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}.txt`);
      return completedResult(ctx, { outputUrl, outputKind: 'text', extraNodePatch: { text } });
    }
    const workerTaskId = await ctx.resolved.enqueueFfmpegWorkerTask({
      jobIdHex: ctx.jobIdHex,
      modelId: ctx.spec.id,
      clerkUserId: ctx.clerkUserId,
    });
    return runningResult(ctx, {
      domainKind: "worker_ffmpeg",
      externalJobId: workerTaskId.toHexString(),
    });
  },
  poll: async (job, resolved) => {
    if (!job.externalJobId) return job;
    const wt = await resolved.findWorkerTaskStatus(job.externalJobId).catch(() => null);
    if (wt?.status === "failed") {
      return settleFailedJob(job, providerFailureText(wt.error, "FFmpeg 處理失敗"), resolved);
    }
    return job;
  },
};
