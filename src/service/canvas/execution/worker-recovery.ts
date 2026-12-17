// Re-attaches canvas jobs and running flows that never got a worker task.
// The generic queue calls this; it does not query canvas collections itself.

import { canvasJobsCollection, canvasProjectsCollection } from "@/dao";
import { runningFlows } from '@/service/canvas/core/active-flows';
import { canvasFlowTask } from '@/service/worker/canvas-flow-task';
import type { EnqueueWorkerTaskInput } from "@/service/worker/task-queue";

export async function recoverCanvasWorkerTasks(
  limit: number,
  enqueue: (input: EnqueueWorkerTaskInput) => Promise<unknown>,
  deps = { jobs: canvasJobsCollection, projects: canvasProjectsCollection },
): Promise<number> {
  const [canvasJobsCol, canvasProjectsCol] = await Promise.all([
    deps.jobs(),
    deps.projects(),
  ]);
  const [activeCanvasJobs, activeCanvasFlows] = await Promise.all([
    canvasJobsCol
      .find({ status: { $in: ["queued", "running"] } })
      .sort({ updatedAt: 1 })
      .limit(limit)
      .toArray(),
    canvasProjectsCol
      // Filter before limiting so completed groups cannot crowd out live projects.
      .find({ $or: [
        { "activeFlowRun.status": "running", "activeFlowRun.aborted": { $ne: true } },
        { parallelFlowRuns: { $exists: true }, $expr: { $anyElementTrue: [{ $map: {
          input: { $objectToArray: { $ifNull: ["$parallelFlowRuns", {}] } }, as: "entry",
          in: { $and: [
            { $eq: ["$$entry.v.status", "running"] },
            { $ne: ["$$entry.v.aborted", true] },
          ] },
        } }] } },
      ] }, { projection: { clerkUserId: 1, activeFlowRun: 1, parallelFlowRuns: 1 } })
      .limit(limit)
      .toArray(),
  ]);

  let enqueued = 0;
  for (const job of activeCanvasJobs) {
    if (!job._id) continue;
    await enqueue({ kind: "canvas_node", targetId: job._id, lane: "cpu" });
    enqueued += 1;
  }
  for (const project of activeCanvasFlows) {
    if (!project._id) continue;
    for (const run of runningFlows(project)) {
      // Only legacy primary runs predate persisted runner identities.
      const payer = run.runnerUserId ?? (run === project.activeFlowRun ? project.clerkUserId : undefined);
      if (!run.flowRunId || !payer) continue;
      await enqueue(canvasFlowTask(project._id, run.flowRunId, payer));
      enqueued += 1;
    }
  }
  return enqueued;
}
