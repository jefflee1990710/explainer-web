import assert from "node:assert/strict";
import { it } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasJob, CanvasProject } from "@/model/canvas";
import type { WorkerTask } from "@/model/worker-task";
import { executeCanvasFlowTask, startCanvasFlowRun, type CanvasFlowWorkerDeps } from "./run";

it('allows reuse of a completed locked input but rejects a forced rerun before scheduling',async()=>{
  const {project,deps} = await fixture(['fast','child']);
  delete project.activeFlowRun;
  project.nodes[0]!.data={status:'completed',outputUrl:'existing',outputKind:'image'};
  project.outputLocks=[{nodeId:'fast',version:1}];
  const input={canvasId:project._id.toHexString(),clerkUserId:'payer',nodeIds:['fast','child']};
  assert.equal((await startCanvasFlowRun({...input,rerunAll:true},deps)).ok,false);
  assert.equal(project.activeFlowRun,undefined);
  assert.equal((await startCanvasFlowRun(input,deps)).ok,true);
});

// Keep jobs separate from graph previews to simulate stale snapshots and worker restarts.
async function fixture(ids = ["fast", "slow", "child", "join"]) {
  const project = {
    _id: new ObjectId(), clerkUserId: "payer",
    nodes: [...ids, "outside"].map(id => ({ id, type: "model", position: { x: 0, y: 0 }, data: {} })),
    edges: [["fast", "child"], ["child", "join"], ["slow", "join"], ["fast", "outside"]]
      .filter(([source, target]) => ids.includes(source!) && [...ids, "outside"].includes(target!))
      .map(([source, target], i) => ({ id: String(i), source, target })),
  } as CanvasProject;
  const submissions: string[] = [];
  const jobs = new Map<string, CanvasJob>();
  const failed: string[] = [];
  const deps: Partial<CanvasFlowWorkerDeps> = {
    findCanvasProject: async () => ({ ...project, activeFlowRun: structuredClone(project.activeFlowRun) }),
    setActiveFlowRun: async (_id, _uid, run) => { project.activeFlowRun = structuredClone(run); },
    scheduleFlowTask: () => {}, claimFlowStep: async () => true,
    markNodeFailed: async (_id, _uid, nodeId) => { failed.push(nodeId); },
    findCanvasJobsByIds: async (_id, _uid, keys) => [...jobs.values()].filter(job => keys.some(key => key.equals(job._id))),
    submitNodeQueued: async ({ nodeId }) => {
      submissions.push(nodeId);
      const job = { _id: new ObjectId(), nodeId, status: "queued" } as CanvasJob;
      jobs.set(nodeId, job);
      return { ok: true, job, creditUsd: 1 };
    },
  };
  const canvasId = project._id.toHexString();
  const result = await startCanvasFlowRun({ canvasId, clerkUserId: "payer", nodeIds: ids, rerunAll: true }, deps);
  assert.ok(result.ok);
  const now = new Date();
  const task: WorkerTask = {
    _id: new ObjectId(), kind: "canvas_flow", lane: "cpu", status: "in_progress",
    targetId: canvasId, payload: { flowRunId: result.activeFlowRun.flowRunId, clerkUserId: "payer" },
    attempts: 1, maxAttempts: 5, nextAttemptAt: now, createdAt: now, updatedAt: now,
  };
  return { project, submissions, jobs, failed, deps, step: () => executeCanvasFlowTask(task, deps) };
}

it("starts the fast child while slow runs, persists both branches and waits for both at the join", async () => {
  const { step, jobs, submissions, project } = await fixture();
  await step();
  jobs.get("fast")!.status = "completed";
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [jobs.get("slow")!, jobs.get("child")!].map(job => job._id.toHexString()));
  jobs.get("child")!.status = "completed";
  await step();
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  jobs.get("slow")!.status = "completed";
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child", "join"]);
  jobs.get("join")!.status = "completed";
  await step();
  assert.equal(project.activeFlowRun?.status, "completed");
});

it("waits through a failed branch and resumes both dependents after manual recovery", async () => {
  const { step, jobs, submissions, failed, project } = await fixture();
  await step();
  jobs.get("fast")!.status = "failed";
  await step();
  assert.deepEqual(failed, []);
  jobs.get("slow")!.status = "completed";
  await step();
  assert.deepEqual(submissions, ["fast", "slow"]);
  assert.equal(project.activeFlowRun?.status, "running");
  project.nodes[0]!.data = { status: "completed", outputUrl: "fresh.png" };
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  jobs.get("child")!.status = "completed";
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child", "join"]);
  jobs.get("join")!.status = "completed";
  await step();
  assert.equal(project.activeFlowRun?.status, "completed");
});

it("does not pre-submit FFmpeg followers that must survive a failed head", async () => {
  const { step, project, deps, submissions } = await fixture(["fast", "child"]);
  project.nodes[0]!.data.modelId = "ffmpeg:trim-speed";
  project.nodes[1]!.data.modelId = "ffmpeg:fade";
  project.edges[0]!.sourceHandle = "output";
  project.edges[0]!.targetHandle = "video";
  project.edges = [project.edges[0]!];
  deps.submitFusedChain = async () => assert.fail("a waiting child must not have a job yet");
  await step();
  assert.deepEqual(submissions, ["fast"]);
});

it("stops dispatching further batches when cancelled mid-step", async () => {
  const { step, project, deps, submissions } = await fixture(Array.from({ length: 8 }, (_, i) => String(i)));
  const submit = deps.submitNodeQueued!;
  deps.submitNodeQueued = async input => {
    project.activeFlowRun!.status = "stopped";
    return submit(input);
  };
  const result = await step();
  assert.equal(result.outcome, "completed");
  assert.ok(submissions.length <= 6);
  assert.equal(project.activeFlowRun?.status, "stopped");
});

it("does not overwrite a newer lease or submit another batch after takeover", async () => {
  const { step, project, deps, submissions } = await fixture(Array.from({ length: 8 }, (_, i) => String(i)));
  const submit = deps.submitNodeQueued!;
  project.activeFlowRun!.stepLockUntil = new Date(Date.now() + 80_000);
  deps.submitNodeQueued = async input => {
    project.activeFlowRun!.stepLockUntil = new Date(Date.now() + 180_000);
    return submit(input);
  };
  const result = await step();
  assert.equal(result.outcome, "requeue");
  assert.ok(submissions.length <= 6);
  assert.ok(project.activeFlowRun?.stepLockUntil);
});

it("bounds concurrent submit calls even for a wide independent graph", async () => {
  const ids = Array.from({ length: 30 }, (_, i) => String(i));
  const { step, deps, submissions } = await fixture(ids);
  const submit = deps.submitNodeQueued!;
  let active = 0, peak = 0;
  deps.submitNodeQueued = async input => {
    peak = Math.max(++active, peak);
    await Promise.resolve();
    active--;
    return submit(input);
  };
  await step();
  assert.ok(peak > 1 && peak <= 6, `peak ${peak}`);
  assert.deepEqual(submissions, ids);
});
