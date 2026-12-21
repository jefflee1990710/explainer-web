import os from "node:os";
import { loadEnvConfig } from "@next/env";
import { probeNvencSupport } from "@/service/ffmpeg/video-encoder";
import {
  ensureWorkerTaskIndexes,
  shouldUseWorkerQueueOnly,
} from "@/service/worker/task-queue";
import { WorkerApiClient } from "./api-client";
import { checkLocalComfyUi } from "./comfy-local";
import { boundedConcurrency, cpuSlots, runTwoLaneWorkerLoop } from './runner';

async function main() {
  loadEnvConfig(process.cwd());

  const workerId =
    process.env.WORKER_ID?.trim() ||
    `vast-${process.env.VAST_CONTAINERLABEL || os.hostname()}-${process.pid}`;

  if (!shouldUseWorkerQueueOnly()) {
    console.log(
      `[worker:${workerId}] WORKER_QUEUE_ENABLED is off. Not claiming tasks. ComfyUI on this box stays the GPU/CPU endpoint.`,
    );
    return;
  }

  const sequenceOnly = process.env.WORKER_SEQUENCE_ONLY === '1';
  const cpuOnly = process.env.WORKER_CPU_ONLY === '1';
  const gpuConcurrency = sequenceOnly || cpuOnly ? 0 : boundedConcurrency(Number(process.env.WORKER_GPU_CONCURRENCY || 1), 1);
  const cpuConcurrency = sequenceOnly ? 1 : boundedConcurrency(Number(process.env.WORKER_CPU_CONCURRENCY || 6), 6);

  // Point ComfyUI client directly at local loopback ComfyUI if running on the Vast GPU box
  const explicitLocalComfyUrl = process.env.COMFY_LOCAL_URL?.trim();
  const localComfyUrl = explicitLocalComfyUrl || "http://127.0.0.1:8188";
  let comfyCheck: Awaited<ReturnType<typeof checkLocalComfyUi>> = cpuOnly ? { ok: false, url: localComfyUrl, error: 'CPU-only worker' } : await checkLocalComfyUi(localComfyUrl);
  for (let i = 0; i < 6 && !cpuOnly && !comfyCheck.ok && explicitLocalComfyUrl; i += 1) {
    await new Promise((r) => setTimeout(r, 2000));
    comfyCheck = await checkLocalComfyUi(localComfyUrl);
  }
  if (!cpuOnly && (comfyCheck.ok || explicitLocalComfyUrl)) {
    process.env.COMFY_BASE_URL = localComfyUrl;
    process.env.COMFY_CLIP_VIDEO_ENABLED =
      process.env.COMFY_CLIP_VIDEO_ENABLED || "true";
    console.log(
      `[worker:${workerId}] Local ComfyUI ${comfyCheck.ok ? "online" : "configured"} at ${localComfyUrl} (${comfyCheck.deviceName ?? "GPU"})`,
    );
  } else {
    console.log(
      `[worker:${workerId}] Local ComfyUI not detected at ${localComfyUrl} (${comfyCheck.error}); using configured COMFY_BASE_URL=${process.env.COMFY_BASE_URL ?? "none"}`,
    );
  }

  const encoderMode = await probeNvencSupport();
  console.log(
    `[worker:${workerId}] FFmpeg video encoder mode: ${encoderMode.toUpperCase()}`,
  );

  await ensureWorkerTaskIndexes();

  const webApiBaseUrl = sequenceOnly ? undefined : process.env.WORKER_WEB_API_URL?.trim();
  const workerApiKey =
    process.env.WORKER_API_KEY?.trim() || process.env.COMFY_API_KEY?.trim();
  // Bind each broker request chain to a unique lease owner using the existing wire format.
  const apiClientForOwner = webApiBaseUrl && workerApiKey
    ? (owner: string) => new WorkerApiClient({ baseUrl: webApiBaseUrl, apiKey: workerApiKey, workerId: owner })
    : undefined;
  const capacities = {
    ffmpeg: Number(process.env.WORKER_FFMPEG_CONCURRENCY || NaN),
    api: Number(process.env.WORKER_API_CONCURRENCY || NaN),
    workflow: Number(process.env.WORKER_WORKFLOW_CONCURRENCY || NaN),
  };
  const cpuCapacities = Object.values(capacities).some(Number.isFinite) ? capacities : undefined;
  const pools = sequenceOnly || apiClientForOwner ? cpuConcurrency
    : cpuSlots(cpuConcurrency, cpuCapacities).map(slot => slot.join('/')).join(',');

  const controller = new AbortController();
  const shutdown = (sig: string) => {
    console.log(`[worker:${workerId}] Received ${sig}, shutting down...`);
    controller.abort();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  console.log(
    `[worker:${workerId}] Started (GPU lanes: ${gpuConcurrency}, CPU slots: ${pools}, API broker: ${apiClientForOwner ? webApiBaseUrl : 'direct-mongodb'})`,
  );

  await runTwoLaneWorkerLoop({
    workerId,
    gpuConcurrency,
    cpuConcurrency,
    signal: controller.signal,
    apiClientForOwner,
    cpuCapacities,
  });
}

main().catch((error) => {
  console.error("[worker] Fatal startup error:", error);
  process.exit(1);
});
