import assert from "node:assert/strict";
import { it } from "node:test";
import { planWaitChange } from './wait';
import { executionWaits } from '@/service/canvas/core/execution-monitor';
import { serializeCanvasFlowRun } from '@/presentation/serialize/canvas';
import { SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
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
  // Input resolution reads the published graph, not the job receipt.
  const publish = (id: string) => {
    const job = jobs.get(id)!;
    job.status = "completed";
    job.outputUrl = `${id}.png`;
    project.nodes.find(n => n.id === id)!.data = { status: "completed", outputUrl: job.outputUrl, lastJobId: job._id.toHexString() };
  };
  return { project, submissions, jobs, publish, failed, deps, task, step: () => executeCanvasFlowTask(task, deps) };
}

async function waitingFixture() {
  const f = await fixture(['fast', 'child', 'slow']);
  const run = f.project.activeFlowRun!;
  run.waitForNodeIds = ['fast'];
  f.project.nodes[0]!.data = { status: 'idle' };
  f.project.nodes[1]!.data = { status: 'queued' };
  const input = { clerkUserId: 'payer', flowRunId: run.flowRunId, nodeId: 'child' };
  const outdatedInputs = [{ id: 'fast', outputUrl: 'old.png' }];
  return { ...f, run, input, outdatedInputs };
}

it('resumes an already queued FFmpeg Sequence once after confirming all four stale clips', async () => {
  const clips = Array.from({ length: 9 }, (_, i) => `clip-${i}`);
  const stale = clips.slice(4, 8);
  const sources = [...clips, 'music'];
  const { project, step, submissions, publish } = await fixture(['cut', ...sources]);
  const run = project.activeFlowRun!;
  Object.assign(run, { waves: [stale, ['cut']], waitForNodeIds: stale, rerunAll: false, rerunNodeIds: ['cut'] });
  project.nodes[0].data = { modelId: SEQUENCE_MODEL_ID, status: 'queued', outputUrl: 'previous.mp4', staleOutputUrl: 'previous.mp4' };
  project.edges = sources.map((id, i) => {
    const outputUrl = id === 'music' ? 'music.mp3' : `${id}.mp4`;
    project.nodes[i + 1].data = { status: 'completed', outputUrl, ...(stale.includes(id) ? { staleOutputUrl: outputUrl } : {}) };
    return { id, source: id, sourceHandle: 'output', target: 'cut', targetHandle: id === 'music' ? 'refAudio' : 'videos' };
  });
  const dto = serializeCanvasFlowRun(project.activeFlowRun!, 'payer');
  assert.equal(executionWaits(project.nodes, project.edges, [dto]).has('cut'), true);
  const blocked = await step();
  assert.ok(blocked.outcome === 'requeue' && blocked.stage === 'blocked' && blocked.delayMs >= 30_000);
  assert.deepEqual(submissions, []);
  const change = planWaitChange(project, { clerkUserId: 'payer', flowRunId: run.flowRunId, nodeId: 'cut',
    outdatedInputs: stale.map(id => ({ id, outputUrl: `${id}.mp4` })) });
  assert.ok(change);
  project.activeFlowRun = change.run;
  await step();
  await step();
  assert.deepEqual(submissions, ['cut']);
  publish('cut');
  assert.equal((await step()).outcome, 'completed');
  assert.equal(project.activeFlowRun?.flowRunId, dto.flowRunId);
  assert.deepEqual(submissions, ['cut']);
});

it('cancels just one waiting write without losing requested siblings or charging the target', async () => {
  const { project, run, input, step, submissions } = await waitingFixture();
  run.requestedNodeIds = ['child', 'slow'];
  const change = planWaitChange(project, input);
  assert.ok(change);
  assert.deepEqual(change.run.requestedNodeIds, ['slow']);
  project.activeFlowRun = change.run;
  await step();
  assert.deepEqual(submissions, ['slow']);
});

it('allows cancelling a downstream wait on a scheduled parent with a cached result', async () => {
  const { project, input, run } = await waitingFixture();
  run.waitForNodeIds = [];
  run.rerunAll = false;
  run.rerunNodeIds = ['child'];
  project.nodes[0]!.data = { status: 'completed', outputUrl: 'current.png' };
  assert.ok(planWaitChange(project, input));
});

it('releases an idle step projected as queued by flow polling', async () => {
  const { project, input } = await waitingFixture();
  project.nodes[1]!.data = {};
  assert.equal(planWaitChange(project, input)?.release, 'idle');
});

it('finishes the last wait without regenerating or clearing an existing preview', async () => {
  const { project, input, run, step, submissions } = await waitingFixture();
  run.settledNodeIds = ['slow'];
  project.nodes[1]!.data.outputUrl = 'previous.png';
  const change = planWaitChange(project, input);
  assert.ok(change);
  assert.equal(change.release, 'completed');
  assert.equal(change.run.status, 'stopped');
  project.activeFlowRun = change.run;
  await step();
  assert.deepEqual(submissions, []);
});

it('does not override a parallel upstream reservation even before its job is queued', async () => {
  const { project, input, run, outdatedInputs } = await waitingFixture();
  project.nodes[0]!.data = { outputUrl: 'old.png', staleOutputUrl: 'old.png' };
  assert.ok(planWaitChange(project, { ...input, outdatedInputs }));
  project.parallelFlowRuns = { 'parallel-upstream': { ...run, flowRunId:'parallel-upstream', waves:[['fast']], waitForNodeIds:[] } };
  assert.ok(!planWaitChange(project, { ...input, outdatedInputs }));
});

it('limits consent to one consumer of a shared outdated preview', async () => {
  const { project, step, submissions, input, outdatedInputs } = await waitingFixture();
  project.edges.push({ ...project.edges[0]!, id:'shared', source:'fast', target:'slow' });
  await step();
  assert.deepEqual(submissions, []);
  project.nodes[0]!.data = { outputUrl:'old.png', staleOutputUrl:'old.png' };
  const change = planWaitChange(project, { ...input, outdatedInputs });
  assert.ok(change);
  project.activeFlowRun = change.run;
  await step();
  await step();
  assert.deepEqual(submissions, ['child']);
  project.nodes[0]!.data.outputUrl = 'fresh.png';
  await step();
  assert.deepEqual(submissions, ['child','slow']);
});

it('rejects another payer, active jobs, assistant approval, scheduled parents and wrong previews', async () => {
  const { project, run, input, outdatedInputs } = await waitingFixture();
  assert.ok(!planWaitChange(project, { ...input, clerkUserId:'other' }));
  assert.ok(!planWaitChange(project, { ...input, outdatedInputs: [] }));
  assert.ok(!planWaitChange(project, { ...input, outdatedInputs: [{ id:'fast', outputUrl:'wrong' }] }));
  project.nodes[1]!.data.lastJobId = new ObjectId().toHexString();
  assert.ok(!planWaitChange(project,input));
  delete project.nodes[1]!.data.lastJobId;
  run.waitForNodeIds = [];
  assert.ok(!planWaitChange(project, { ...input, outdatedInputs }));
  run.assistantApproval = { settings:'', costs:{} };
  assert.ok(!planWaitChange(project,input));
});

it('does not consume an old preview before the observed job publishes its file', async () => {
  const { project, run, step, jobs, submissions } = await waitingFixture();
  const job = { _id: new ObjectId(), nodeId: 'fast', status: 'completed', outputUrl: 'new.png' } as CanvasJob;
  jobs.set('fast', job);
  run.activeWaveJobIds = [job._id.toHexString()];
  project.nodes[0]!.data = { status: 'completed', outputUrl: 'old.png' };
  await step();
  assert.deepEqual(submissions, ['slow']);
  project.nodes[0]!.data.outputUrl = 'new.png';
  await step();
  assert.deepEqual(submissions, ['slow','child']);
});

it('drops obsolete observers and does not inherit a failed external job', async () => {
  const { project, run, step, jobs, submissions, publish } = await waitingFixture();
  const job = { _id:new ObjectId(), nodeId:'fast', status:'failed' } as CanvasJob;
  jobs.set('fast', job);
  run.activeWaveJobIds = [job._id.toHexString()];
  project.nodes[0]!.data.status = 'failed';
  await step();
  assert.deepEqual(project.activeFlowRun!.failedNodeIds, []);
  assert.deepEqual(submissions,['slow']);
  project.edges = [];
  await step();
  publish('slow'); publish('child');
  await step();
  assert.equal(project.activeFlowRun!.status,'completed');
});

it("starts the fast child while slow runs, persists both branches and waits for both at the join", async () => {
  const { step, jobs, publish, submissions, project } = await fixture();
  await step();
  publish("fast");
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [jobs.get("slow")!, jobs.get("child")!].map(job => job._id.toHexString()));
  publish("child");
  await step();
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  publish("slow");
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child", "join"]);
  publish("join");
  await step();
  assert.equal(project.activeFlowRun?.status, "completed");
});

it("waits for the actual rerun output even when the old preview has no stale marker", async () => {
  const { step, jobs, publish, submissions, project } = await fixture(["fast", "child"]);
  project.nodes[0]!.data = { status: "completed", outputUrl: "old.png" };
  await step();
  const rerun = jobs.get("fast")!;
  rerun.status = "completed";
  rerun.outputUrl = "fast.png";
  await step();
  await step();
  assert.deepEqual(submissions, ["fast"]);
  publish("fast");
  await step();
  assert.deepEqual(submissions, ["fast", "child"]);
});

it("rechecks an already settled parent while the other input of a join finishes", async () => {
  const { step, publish, submissions, project } = await fixture();
  await step();
  publish("fast");
  await step();
  publish("child");
  await step();
  const child = project.nodes.find(n => n.id === "child")!.data;
  child.staleOutputUrl = child.outputUrl;
  delete child.outputUrl;
  publish("slow");
  assert.equal((await step()).outcome, "requeue");
  assert.deepEqual(submissions, ["fast", "slow", "child"]);
  child.outputUrl = "child-new.png";
  await step();
  assert.deepEqual(submissions, ["fast", "slow", "child", "join"]);
});

it('skips failed descendants transitively, preserves previews and drains independent jobs', async () => {
  const { step, jobs, publish, submissions, failed, project } = await fixture();
  const preview = { status: 'completed' as const, outputUrl: 'old.png' };
  project.nodes[0]!.data = { ...preview };
  project.nodes[2]!.data = { ...preview };
  await step();
  jobs.get('fast')!.status = 'failed';
  assert.equal((await step()).outcome, 'requeue');
  assert.deepEqual(failed, ['join']);
  assert.deepEqual(project.nodes[2]!.data, preview);
  assert.deepEqual(project.activeFlowRun!.blockedNodeIds, ['child', 'join']);
  assert.deepEqual(serializeCanvasFlowRun(project.activeFlowRun!).pendingNodeIds, ['slow']);
  publish('slow');
  assert.deepEqual(await step(), { outcome: 'completed', stage: 'flow_failed' });
  assert.deepEqual(project.activeFlowRun!.failedNodeIds, ['fast']);
  assert.equal(project.activeFlowRun!.creditBlocked, undefined);
  assert.deepEqual(submissions, ['fast', 'slow']);
});

it('terminates a parked wave-three Sequence and reuses successful writers on explicit retry', async () => {
  const texts = ['t1', 't2', 't3'];
  const videos = ['v1', 'v2', 'v3'];
  const ids = [...texts, ...videos, 'cut'];
  const { project, step, submissions, failed, deps, publish, task: original } = await fixture(ids);
  project.edges = videos.flatMap((id, i) => [
    { id: `prompt-${i}`, source: texts[i]!, sourceHandle: 'output', target: id, targetHandle: 'prompt' },
    { id: `clip-${i}`, source: id, sourceHandle: 'output', target: 'cut', targetHandle: 'videos' },
  ]);
  texts.forEach((id, i) => { project.nodes[i]!.data = { status: 'completed', outputUrl: `${id}.txt`, outputKind: 'text' }; });
  videos.forEach((_, i) => { project.nodes[i+3]!.data = { status: 'failed', lastError: 'USD Credit 餘額不足，無法扣款' }; });
  project.nodes[6]!.data = { status: 'idle', modelId: SEQUENCE_MODEL_ID };
  Object.assign(project.activeFlowRun!, { waveIndex: 2, currentWave: 3, waves: [texts, videos, ['cut']],
    totalWaves: 3, failedNodeIds: videos, settledNodeIds: texts });
  assert.deepEqual(await step(), { outcome: 'completed', stage: 'flow_failed' });
  const dto = serializeCanvasFlowRun(project.activeFlowRun!);
  assert.deepEqual(dto.failedNodeIds, videos);
  assert.deepEqual(dto.blockedNodeIds, ['cut']);
  assert.equal(dto.creditBlocked, true);
  assert.equal(dto.error, 'INSUFFICIENT_CREDIT');
  assert.deepEqual(failed, ['cut']);
  assert.deepEqual(await step(), { outcome: 'completed', stage: 'flow_failed' });
  assert.deepEqual(submissions, []);

  const canvasId = project._id.toHexString();
  const retry = await startCanvasFlowRun({ canvasId, clerkUserId: 'payer', nodeIds: ids }, deps);
  assert.ok(retry.ok);
  const task: WorkerTask = { ...original, payload: { clerkUserId: 'payer', flowRunId: retry.activeFlowRun.flowRunId } };
  await executeCanvasFlowTask(task, deps);
  assert.deepEqual(submissions, videos);
  videos.forEach(publish);
  await executeCanvasFlowTask(task, deps);
  assert.deepEqual(submissions, [...videos, 'cut']);
});

it('keeps an unrelated manual wait but drops observers needed only by skipped nodes', async () => {
  const { project, step, deps, submissions, publish } = await fixture(['fast', 'child', 'slow', 'external', 'obsolete']);
  project.activeFlowRun!.waitForNodeIds = ['external', 'obsolete'];
  project.edges.push({ ...project.edges[0]!, id: 'external', source: 'external', target: 'slow' },
    { ...project.edges[0]!, id: 'obsolete', source: 'obsolete', target: 'child' });
  const submit = deps.submitNodeQueued!;
  deps.submitNodeQueued = async input => input.nodeId === 'fast' ? { ok: false, error: 'Invalid inputs' } : submit(input);
  const parked = await step();
  assert.ok(parked.outcome === 'requeue' && parked.stage === 'blocked');
  assert.deepEqual(project.activeFlowRun!.blockedNodeIds, ['child']);
  assert.deepEqual(submissions, []);
  project.nodes[3]!.data = { status: 'completed', outputUrl: 'manual.png' };
  await step();
  assert.deepEqual(submissions, ['slow']);
  publish('slow');
  assert.deepEqual(await step(), { outcome: 'completed', stage: 'flow_failed' });
});

it('recognizes a typed credit rejection without relying on its message', async () => {
  const { project, step, deps, failed } = await fixture(['fast', 'child']);
  deps.submitNodeQueued = async () => ({ ok: false, code: 'INSUFFICIENT_CREDIT', error: 'Payment declined' });
  assert.deepEqual(await step(), { outcome: 'completed', stage: 'flow_failed' });
  assert.equal(project.activeFlowRun!.creditBlocked, true);
  assert.deepEqual(failed, ['fast', 'child']);
});

it("keeps a late upstream wait pending until the next tick without failing the child", async () => {
  const { step, deps, publish, submissions, failed } = await fixture(["fast", "child"]);
  await step();
  publish("fast");
  const submit = deps.submitNodeQueued!;
  let attempts = 0;
  deps.submitNodeQueued = async () => {
    assert.equal(++attempts, 1);
    return { ok: false, upstreamPending: true, error: "Input changed" };
  };
  assert.equal((await step()).outcome, "requeue");
  assert.deepEqual(failed, []);
  deps.submitNodeQueued = submit;
  await step();
  assert.deepEqual(submissions, ["fast", "child"]);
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
