import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasFlowRunState, CanvasJob, CanvasNode, CanvasProject } from "@/model/canvas";
import type { WorkerTask } from "@/model/worker-task";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import {
  type CanvasFlowWorkerDeps,
  busyUpstreamModelIds,
  executeCanvasFlowTask,
  executeCanvasNodeTask,
  filterFlowWaves,
  startCanvasNodeAfterUpstream,
  startCanvasFlowRun,
  stopCanvasFlowRun,
} from "@/service/canvas/execution/worker-runner";

function makeProject(nodes: CanvasNode[], edges: CanvasProject["edges"] = []): CanvasProject {
  const now = new Date("2026-11-20T00:00:00.000Z");
  return {
    _id: new ObjectId(),
    clerkUserId: "user-1",
    title: "Worker Canvas",
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

it('submits every assistant-approved parallel node once without racing graph claims', async () => {
  const project=makeProject(['a','b'].map(id=>({id,type:'model',position:{x:0,y:0},data:{modelId:'scro:tts',prompt:'hi'}})));
  project.activeFlowRun={flowRunId:'approved',runnerUserId:'editor',status:'running',currentWave:1,totalWaves:1,waveIndex:0,waves:[['a','b']],activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date(),assistantApproval:{settings:'approved',costs:{a:0.02,b:0.02}}};
  let submitting=false;const charged:string[]=[];
  const now=new Date();
  const result=await executeCanvasFlowTask({_id:new ObjectId(),kind:'canvas_flow',lane:'cpu',status:'in_progress',targetId:project._id.toHexString(),payload:{flowRunId:'approved',clerkUserId:'editor'},attempts:1,maxAttempts:5,nextAttemptAt:now,createdAt:now,updatedAt:now},{
    findCanvasProject:async()=>project,claimFlowStep:async()=>true,
    submitNodeQueued:async({nodeId,clerkUserId})=>{
      assert.equal(submitting,false,'approved graph claims must not race');submitting=true;
      await new Promise<void>(resolve=>setImmediate(resolve));
      assert.equal(clerkUserId,'editor');charged.push(nodeId);submitting=false;
      return {ok:true,creditUsd:1,job:{_id:new ObjectId(),canvasId:project._id,nodeId,clerkUserId,provider:'scro',modelId:'scro:tts',providerModelId:'tts',status:'queued',inputSnapshot:{},chargedUsd:0.02,createdAt:now,updatedAt:now}};
    },setActiveFlowRun:async(_id,_user,run)=>{project.activeFlowRun=run;return true;},
  });
  assert.equal(result.outcome,'requeue');assert.deepEqual(charged,['a','b']);assert.deepEqual(project.activeFlowRun.failedNodeIds,[]);assert.equal(project.activeFlowRun.activeWaveJobIds.length,2);
});

describe("canvas worker runner — single node", () => {
  it("dispatches queued job and requeues when provider is async running, then completes on poll", async () => {
    const project = makeProject([
      {
        id: "vid",
        type: "model",
        position: { x: 0, y: 0 },
        data: { modelId: "openrouter:minimax/hailuo-3", prompt: "Cat running" },
      },
    ]);
    const job: CanvasJob = {
      _id: new ObjectId(),
      clerkUserId: "user-1",
      canvasId: project._id,
      nodeId: "vid",
      provider: "openrouter",
      modelId: "openrouter:minimax/hailuo-3",
      providerModelId: "minimax/hailuo-3",
      status: "queued",
      inputSnapshot: { prompt: "Cat running" },
      chargedUsd: 0.5,
      outputKind: "video",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const first = await executeCanvasNodeTask(job._id, {
      findCanvasJob: async () => ({ ...job }),
      dispatchQueuedJob: async () => {
        job.status = "running";
        job.externalJobId = "or-123";
        return { ...job };
      },
      pollRunningJob: async () => ({ ...job }),
      runFfmpegJob: async () => ({ outcome: "completed", outputUrl: "" }),
    });
    assert.equal(first.outcome, "requeue");

    const second = await executeCanvasNodeTask(job._id, {
      findCanvasJob: async () => ({ ...job }),
      dispatchQueuedJob: async () => ({ ...job }),
      pollRunningJob: async () => ({
        ...job,
        status: "completed",
        outputUrl: "https://blob.example/cat.mp4",
      }),
      runFfmpegJob: async () => ({ outcome: "completed", outputUrl: "" }),
    });
    assert.equal(second.outcome, "completed");
    if (second.outcome === "completed") {
      assert.equal(second.outputUrl, "https://blob.example/cat.mp4");
    }
  });

  it("executes ffmpeg:* jobs directly inside canvas_node worker task", async () => {
    const jobId = new ObjectId();
    const ffJob: CanvasJob = {
      _id: jobId,
      clerkUserId: "user-1",
      canvasId: new ObjectId(),
      nodeId: "ff",
      provider: "ffmpeg",
      modelId: "ffmpeg:concat",
      providerModelId: "concat",
      status: "queued",
      domainKind: "worker_ffmpeg",
      inputSnapshot: { videos: ["https://blob.example/1.mp4"] },
      chargedUsd: 0,
      outputKind: "video",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const res = await executeCanvasNodeTask(jobId, {
      findCanvasJob: async () => ({ ...ffJob }),
      dispatchQueuedJob: async () => ({ ...ffJob }),
      pollRunningJob: async () => ({ ...ffJob }),
      runFfmpegJob: async () => ({
        outcome: "completed",
        outputUrl: "https://blob.example/concat.mp4",
      }),
    });
    assert.equal(res.outcome, "completed");
    if (res.outcome === "completed") {
      assert.equal(res.outputUrl, "https://blob.example/concat.mp4");
    }
  });
});

describe("canvas worker runner — multi-wave flow", () => {
  it("runs wave 1, requeues until wave 1 finishes, then runs wave 2 and finishes flow", async () => {
    const project = makeProject(
      [
        {
          id: "img",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "openrouter:bytedance-seed/seedream-5-0-pro", prompt: "Fox" },
        },
        {
          id: "vid",
          type: "model",
          position: { x: 300, y: 0 },
          data: { modelId: "openrouter:minimax/hailuo-3", prompt: "Fox moves" },
        },
      ],
      [
        {
          id: "e1",
          source: "img",
          sourceHandle: "output",
          target: "vid",
          targetHandle: "startImage",
        },
      ],
    );

    const job1Id = new ObjectId();
    const job2Id = new ObjectId();
    const jobs = new Map<string, CanvasJob>();
    let scheduledFlow = false;

    const flowDeps = {
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => {
        project.activeFlowRun = run;
      },
      scheduleFlowTask: () => {
        scheduledFlow = true;
      },
      submitNodeQueued: async ({ nodeId }: { nodeId: string }) => {
        const jId = nodeId === "img" ? job1Id : job2Id;
        const job: CanvasJob = {
          _id: jId,
          clerkUserId: "user-1",
          canvasId: project._id,
          nodeId,
          provider: "openrouter",
          modelId: nodeId === "img" ? "openrouter:bytedance-seed/seedream-5-0-pro" : "openrouter:minimax/hailuo-3",
          providerModelId: nodeId === "img" ? "seedream-5-0-pro" : "minimax/hailuo-3",
          status: "queued",
          inputSnapshot: {},
          chargedUsd: 0.15,
          outputKind: nodeId === "img" ? "image" : "video",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        jobs.set(jId.toHexString(), job);
        return { ok: true as const, job, creditUsd: 9 };
      },
      findCanvasJobsByIds: async (_cid: ObjectId, _uid: string, ids: ObjectId[]) =>
        ids.map((id) => jobs.get(id.toHexString())!).filter(Boolean),
      claimFlowStep: async () => true,
    };

    const startRes = await startCanvasFlowRun(
      { clerkUserId: "user-1", canvasId: project._id.toHexString() },
      flowDeps,
    );
    assert.equal(startRes.ok, true);
    assert.equal(scheduledFlow, true);
    assert.deepEqual(project.activeFlowRun?.waves, [["img"], ["vid"]]);

    const task: WorkerTask = {
      _id: new ObjectId(),
      kind: "canvas_flow",
      lane: "cpu",
      status: "in_progress",
      targetId: project._id.toHexString(),
      payload: { flowRunId: project.activeFlowRun!.flowRunId, clerkUserId: "user-1" },
      attempts: 1,
      maxAttempts: 5,
      nextAttemptAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Wave 1 starts `img` -> requeues
    const step1 = await executeCanvasFlowTask(task, flowDeps);
    assert.equal(step1.outcome, "requeue");
    assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [job1Id.toHexString()]);

    // Complete Wave 1 job
    jobs.get(job1Id.toHexString())!.status = "completed";
    project.nodes[0]!.data.status = "completed";
    project.nodes[0]!.data.outputUrl = "https://blob.example/fox.png";

    // Wave 1 done -> submits Wave 2 `vid` -> requeues
    const step2 = await executeCanvasFlowTask(task, flowDeps);
    assert.equal(step2.outcome, "requeue");
    assert.equal(project.activeFlowRun?.currentWave, 2);
    assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [job2Id.toHexString()]);

    // Complete Wave 2 job -> flow completes
    jobs.get(job2Id.toHexString())!.status = "completed";
    const step3 = await executeCanvasFlowTask(task, flowDeps);
    assert.equal(step3.outcome, "completed");
    assert.equal(project.activeFlowRun?.status, "completed");
  });

  it("reuses a current completed node but regenerates one marked as an old version", async () => {
    const done = (id: string) => ({ status: "completed" as const, outputUrl: `https://blob.example/${id}` });
    const project = makeProject(
      [
        { id: "a", type: "model", position: { x: 0, y: 0 }, data: { modelId: "scro:tts", prompt: "hi", ...done("a") } },
        {
          id: "b",
          type: "model",
          position: { x: 300, y: 0 },
          data: { modelId: "scro:tts", prompt: "yo", ...done("b"), staleOutputUrl: "https://blob.example/b" },
        },
      ],
      [],
    );
    const submitted: string[] = [];
    const flowDeps = {
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => {
        project.activeFlowRun = run;
      },
      scheduleFlowTask: () => {},
      submitNodeQueued: async ({ nodeId }: { nodeId: string }) => {
        submitted.push(nodeId);
        const job = {
          _id: new ObjectId(),
          clerkUserId: "user-1",
          canvasId: project._id,
          nodeId,
          provider: "openrouter",
          modelId: "scro:tts",
          providerModelId: "tts",
          status: "queued",
          inputSnapshot: {},
          chargedUsd: 0.02,
          outputKind: "audio",
          createdAt: new Date(),
          updatedAt: new Date(),
        } as CanvasJob;
        return { ok: true as const, job, creditUsd: 9 };
      },
      findCanvasJobsByIds: async () => [],
      claimFlowStep: async () => true,
    };
    await startCanvasFlowRun({ clerkUserId: "user-1", canvasId: project._id.toHexString() }, flowDeps);
    await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: project.activeFlowRun!.flowRunId, clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      flowDeps,
    );
    assert.deepEqual(submitted, ["b"]);
    assert.deepEqual(project.activeFlowRun?.rerunNodeIds, ["b"]);
  });

  it("regenerates every completed node when Run Flow asks to run all", async () => {
    const done = (id: string) => ({ status: "completed" as const, outputUrl: `https://blob.example/${id}` });
    const project = makeProject([
      { id: "a", type: "model", position: { x: 0, y: 0 }, data: { modelId: "scro:tts", prompt: "hi", ...done("a") } },
      { id: "b", type: "model", position: { x: 300, y: 0 }, data: { modelId: "scro:tts", prompt: "yo", ...done("b") } },
    ]);
    const submitted: string[] = [];
    const flowDeps = {
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => {
        project.activeFlowRun = run;
      },
      scheduleFlowTask: () => {},
      submitNodeQueued: async ({ nodeId }: { nodeId: string }) => {
        submitted.push(nodeId);
        const job = {
          _id: new ObjectId(),
          clerkUserId: "user-1",
          canvasId: project._id,
          nodeId,
          provider: "openrouter",
          modelId: "scro:tts",
          providerModelId: "tts",
          status: "queued",
          inputSnapshot: {},
          chargedUsd: 0.02,
          outputKind: "audio",
          createdAt: new Date(),
          updatedAt: new Date(),
        } as CanvasJob;
        return { ok: true as const, job, creditUsd: 9 };
      },
      findCanvasJobsByIds: async () => [],
      claimFlowStep: async () => true,
    };
    await startCanvasFlowRun(
      { clerkUserId: "user-1", canvasId: project._id.toHexString(), rerunAll: true },
      flowDeps,
    );
    assert.equal(project.activeFlowRun?.rerunAll, true);
    await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: project.activeFlowRun!.flowRunId, clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      flowDeps,
    );
    assert.deepEqual(submitted, ["a", "b"]);
  });

  it("regenerates an already generated downstream node when an upstream preview is old", async () => {
    const done = (id: string) => ({ status: "completed" as const, outputUrl: `https://blob.example/${id}` });
    const project = makeProject(
      [
        {
          id: "frame",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "google:gemini-nano-banana-2.1", prompt: "still", ...done("frame"), staleOutputUrl: "https://blob.example/frame" },
        },
        {
          id: "video",
          type: "model",
          position: { x: 320, y: 0 },
          data: { modelId: "minimax:MiniMax-H3", prompt: "motion", ...done("video") },
        },
      ],
      [{ id: "e", source: "frame", sourceHandle: "output", target: "video", targetHandle: "startImage" }],
    );
    const submitted: string[] = [];
    const jobs = new Map<string, CanvasJob>();
    const flowDeps = {
      findCanvasProject: async () => ({ ...project, nodes: project.nodes.map((n) => ({ ...n, data: { ...n.data } })) }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => {
        project.activeFlowRun = run;
      },
      scheduleFlowTask: () => {},
      submitNodeQueued: async ({ nodeId }: { nodeId: string }) => {
        submitted.push(nodeId);
        const job = {
          _id: new ObjectId(),
          clerkUserId: "user-1",
          canvasId: project._id,
          nodeId,
          provider: "openrouter",
          modelId: "x",
          providerModelId: "x",
          status: "queued",
          inputSnapshot: {},
          chargedUsd: 0.1,
          outputKind: "image",
          createdAt: new Date(),
          updatedAt: new Date(),
        } as CanvasJob;
        jobs.set(job._id.toHexString(), job);
        return { ok: true as const, job, creditUsd: 9 };
      },
      findCanvasJobsByIds: async (_canvasId: ObjectId, _uid: string, ids: ObjectId[]) =>
        ids.map((id) => jobs.get(id.toHexString())).filter((job): job is CanvasJob => Boolean(job)),
      claimFlowStep: async () => true,
    };
    await startCanvasFlowRun({ clerkUserId: "user-1", canvasId: project._id.toHexString() }, flowDeps);
    assert.deepEqual(project.activeFlowRun?.rerunNodeIds, ["frame", "video"]);
    const task: WorkerTask = {
      _id: new ObjectId(),
      kind: "canvas_flow",
      lane: "cpu",
      status: "in_progress",
      targetId: project._id.toHexString(),
      payload: { flowRunId: project.activeFlowRun!.flowRunId, clerkUserId: "user-1" },
      attempts: 1,
      maxAttempts: 5,
      nextAttemptAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const step1 = await executeCanvasFlowTask(task, flowDeps);
    assert.equal(step1.outcome, "requeue");
    assert.deepEqual(submitted, ["frame"]);
    for (const job of jobs.values()) job.status = "completed";
    const step2 = await executeCanvasFlowTask(task, flowDeps);
    assert.equal(step2.outcome, "requeue");
    // A job receipt alone does not replace the old preview used by input resolution.
    assert.deepEqual(submitted, ["frame"]);
    project.nodes[0]!.data.outputUrl = "https://blob.example/frame-v2";
    await executeCanvasFlowTask(task, flowDeps);
    assert.deepEqual(submitted, ["frame", "video"]);
  });

  it("halts gracefully when stopCanvasFlowRun sets aborted = true", async () => {
    const project = makeProject([
      {
        id: "img",
        type: "model",
        position: { x: 0, y: 0 },
        data: { modelId: "openrouter:bytedance-seed/seedream-5-0-pro", prompt: "Fox" },
      },
    ]);
    project.activeFlowRun = {
      flowRunId: "flow-1",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["img"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };

    await stopCanvasFlowRun(
      { clerkUserId: "user-1", canvasId: project._id.toHexString() },
      {
        abortFlowRun: async () => {
          project.activeFlowRun!.aborted = true;
          project.activeFlowRun!.status = "stopped";
        },
      },
    );

    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-1", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        setActiveFlowRun: async (_id, _uid, run) => {
          project.activeFlowRun = run;
        },
      },
    );
    assert.equal(res.outcome, "completed");
    if (res.outcome === "completed") {
      assert.equal(res.stage, "flow_aborted");
    }
  });

  it("writes node failed status & lastError when submitNodeQueued fails inside executeCanvasFlowTask", async () => {
    const project = makeProject([
      {
        id: "img",
        type: "model",
        position: { x: 0, y: 0 },
        data: { modelId: "openrouter:bytedance-seed/seedream-5-0-pro", prompt: "Fox" },
      },
    ]);
    project.activeFlowRun = {
      flowRunId: "flow-fail",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["img"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };

    const markedFailed: Array<{ nodeId: string; error: string }> = [];
    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-fail", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        setActiveFlowRun: async (_id, _uid, run) => {
          project.activeFlowRun = run;
        },
        submitNodeQueued: async () => ({
          ok: false,
          error: "USD Credit 餘額不足",
        }),
        markNodeFailed: async (_cid, _uid, nodeId, error) => {
          markedFailed.push({ nodeId, error });
        },
        claimFlowStep: async () => true,
      },
    );
    assert.equal(res.outcome, "completed");
    assert.equal(project.activeFlowRun?.status, "failed");
    assert.deepEqual(markedFailed, [{ nodeId: "img", error: "USD Credit 餘額不足" }]);
  });

  it("releases a queued dependent after a previous wave failed", async () => {
    const project = makeProject(
      [
        { id: "vid", type: "model", position: { x: 0, y: 0 }, data: { modelId: "openrouter:minimax/hailuo-3" } },
        { id: "concat", type: "model", position: { x: 300, y: 0 }, data: { modelId: "ffmpeg:concat", status: "queued" } },
      ],
      [{ id: "e1", source: "vid", sourceHandle: "output", target: "concat", targetHandle: "videos" }],
    );
    project.activeFlowRun = {
      flowRunId: "flow-up",
      status: "running",
      currentWave: 2,
      totalWaves: 2,
      waveIndex: 1,
      waves: [["vid"], ["concat"]],
      activeWaveJobIds: [],
      failedNodeIds: ["vid"],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };
    const markedFailed: Array<{ nodeId: string; error: string }> = [];
    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-up", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        setActiveFlowRun: async (_id, _uid, run) => {
          project.activeFlowRun = run;
        },
        markNodeFailed: async (_cid, _uid, nodeId, error) => {
          markedFailed.push({ nodeId, error });
        },
        claimFlowStep: async () => true,
      },
    );
    assert.equal(res.outcome, "completed");
    assert.equal(project.activeFlowRun?.status, "failed");
    assert.deepEqual(markedFailed, [{ nodeId: 'concat', error: '上游節點失敗，這個節點沒有執行' }]);
    assert.deepEqual(project.activeFlowRun.blockedNodeIds, ['concat']);
    assert.deepEqual(project.activeFlowRun.failedNodeIds, ["vid"]);
  });

  it("does not submit a wave while another step holds the flow lock", async () => {
    const project = makeProject([
      {
        id: "img",
        type: "model",
        position: { x: 0, y: 0 },
        data: { modelId: "openrouter:bytedance-seed/seedream-5-0-pro", prompt: "Fox" },
      },
    ]);
    project.activeFlowRun = {
      flowRunId: "flow-lock",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["img"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };
    let submitted = 0;
    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-lock", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        claimFlowStep: async () => false,
        submitNodeQueued: async () => {
          submitted += 1;
          return { ok: false, error: "should not submit" };
        },
      },
    );
    assert.equal(res.outcome, "requeue");
    if (res.outcome === "requeue") assert.equal(res.stage, "flow_locked");
    assert.equal(submitted, 0);
    assert.equal(project.activeFlowRun?.status, "running");
  });
});

describe("waiting for a running upstream node", () => {
  const nodes: CanvasNode[] = [
    { id: "img", type: "model", position: { x: 0, y: 0 }, data: { modelId: "openrouter:img", status: "running", lastJobId: "" } },
    { id: "done", type: "model", position: { x: 0, y: 0 }, data: { modelId: "openrouter:img", status: "completed", outputUrl: "https://blob.example/end.png" } },
    { id: "vid", type: "model", position: { x: 0, y: 0 }, data: { modelId: "openrouter:minimax/hailuo-3" } },
  ];
  const edges = [
    { id: "e1", source: "img", sourceHandle: "output", target: "vid", targetHandle: "startImage" },
    { id: "e2", source: "done", sourceHandle: "output", target: "vid", targetHandle: "endImage" },
  ];

  it("lists only wired upstream model nodes that are still busy", () => {
    assert.deepEqual(busyUpstreamModelIds(nodes, edges, "vid"), ["img"]);
    assert.deepEqual(busyUpstreamModelIds(nodes, edges, "img"), []);
  });

  it("queues a manual run for an intact outdated input until its replacement is published", async () => {
    const project = makeProject(structuredClone(nodes), edges);
    const source = project.nodes[0]!.data;
    Object.assign(source, { status: "completed", outputUrl: "old.png", staleOutputUrl: "old.png", lastJobId: new ObjectId().toHexString() });
    project.nodes[2]!.data.prompt = "A fox running";
    const input = { clerkUserId: project.clerkUserId, canvasId: project._id.toHexString(), nodeId: "vid" };
    const submitted: string[] = [];
    const deps: Partial<CanvasFlowWorkerDeps> = {
      getCatalog: async () => [...STATIC_CANVAS_MODELS],
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id, _uid, run, options) => {
        project.activeFlowRun = run;
        if (!options?.onlyIfRunningFlowId) assert.equal(options?.queueNodeId, "vid");
      },
      scheduleFlowTask: () => {}, claimFlowStep: async () => true,
      submitNodeQueued: async ({ nodeId }) => {
        submitted.push(nodeId);
        return { ok: true, job: { _id: new ObjectId(), nodeId, status: "completed" } as CanvasJob, creditUsd: 9 };
      },
    };
    const started = await startCanvasNodeAfterUpstream(input, deps);
    source.status = 'running';
    delete source.lastJobId;
    assert.ok(started?.ok, JSON.stringify(started));
    assert.deepEqual(started.waitingOn, ["img"]);
    assert.deepEqual(started.activeFlowRun.waitForNodeIds, ["img"]);
    const task: WorkerTask = {
      _id: new ObjectId(), kind: "canvas_flow", lane: "cpu", status: "in_progress",
      targetId: input.canvasId, payload: { flowRunId: started.activeFlowRun.flowRunId, clerkUserId: input.clerkUserId },
      attempts: 1, maxAttempts: 5, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    };
    assert.equal((await executeCanvasFlowTask(task, deps)).outcome, "requeue");
    assert.deepEqual(submitted, []);
    assert.equal(source.outputUrl, "old.png");
    assert.equal(await startCanvasNodeAfterUpstream({ ...input, nodeId: "img" }, deps), null);
    source.status = 'completed';
    source.outputUrl = "new.png";
    await executeCanvasFlowTask(task, deps);
    await executeCanvasFlowTask(task, deps);
    assert.deepEqual(submitted, ["vid"]);
  });

  it("watches the upstream job already running instead of submitting it again, then runs the target", async () => {
    const upstreamJobId = new ObjectId();
    const project = makeProject(
      [
        { ...nodes[0]!, data: { ...nodes[0]!.data, lastJobId: upstreamJobId.toHexString() } },
        nodes[1]!,
        nodes[2]!,
      ],
      edges,
    );
    const jobs = new Map<string, CanvasJob>();
    jobs.set(upstreamJobId.toHexString(), {
      _id: upstreamJobId,
      clerkUserId: "user-1",
      canvasId: project._id,
      nodeId: "img",
      provider: "openrouter",
      modelId: "openrouter:img",
      providerModelId: "img",
      status: "running",
      inputSnapshot: {},
      chargedUsd: 0.1,
      outputKind: "image",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const submitted: string[] = [];
    const queued: string[] = [];
    const deps = {
      getCatalog: async () => [{ id: nodes[2]!.data.modelId, providerModelId: nodes[2]!.data.modelId, inputs: [], output: { type: "video" } }] as unknown as import("@/model/canvas-model").CanvasModelSpec[],
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState, options?: { queueNodeId?: string }) => {
        project.activeFlowRun = run;
        if (options?.queueNodeId) queued.push(options.queueNodeId);
      },
      scheduleFlowTask: () => {},
      markNodeQueued: async (_cid: ObjectId, _uid: string, nodeId: string) => {
        queued.push(nodeId);
      },
      submitNodeQueued: async ({ nodeId }: { nodeId: string }) => {
        submitted.push(nodeId);
        const job = { ...jobs.get(upstreamJobId.toHexString())!, _id: new ObjectId(), nodeId, status: "queued" as const };
        jobs.set(job._id.toHexString(), job);
        return { ok: true as const, job, creditUsd: 9 };
      },
      findCanvasJobsByIds: async (_cid: ObjectId, _uid: string, ids: ObjectId[]) =>
        ids.map((id) => jobs.get(id.toHexString())!).filter(Boolean),
      claimFlowStep: async () => true,
    };

    const started = await startCanvasNodeAfterUpstream(
      { clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeId: "vid" },
      deps,
    );
    assert.ok(started && started.ok);
    assert.deepEqual(started.waitingOn, ["img"]);
    assert.deepEqual(queued, ["vid"]);
    assert.deepEqual(project.activeFlowRun?.waves, [["img"], ["vid"]]);

    const task: WorkerTask = {
      _id: new ObjectId(),
      kind: "canvas_flow",
      lane: "cpu",
      status: "in_progress",
      targetId: project._id.toHexString(),
      payload: { flowRunId: project.activeFlowRun!.flowRunId, clerkUserId: "user-1" },
      attempts: 1,
      maxAttempts: 5,
      nextAttemptAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    // The job can finish after the graph read but before the scheduler adopts it.
    jobs.get(upstreamJobId.toHexString())!.status = "completed";
    await executeCanvasFlowTask(task, { ...deps, markNodeFailed: async () => { assert.fail("a completed upstream is not a failure"); } });
    assert.deepEqual(submitted, []);
    assert.equal(project.activeFlowRun?.status, "running");
    assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [upstreamJobId.toHexString()]);

    // Job settlement may precede publication of its result to the graph.
    await executeCanvasFlowTask(task, deps);
    assert.deepEqual(submitted, []);
    jobs.get(upstreamJobId.toHexString())!.status = "completed";
    project.nodes[0]!.data.status = "completed";
    project.nodes[0]!.data.outputUrl = "https://blob.example/img.png";
    await executeCanvasFlowTask(task, deps);
    assert.deepEqual(submitted, ["vid"]);
  });

  it("appends a request to the current last wave, deduplicates clicks, and consumes the fresh image once", async () => {
    const project = makeProject(nodes.map((node) => ({ ...node, data: { ...node.data } })), edges);
    const upstreamId = new ObjectId();
    project.nodes[0]!.data.lastJobId = upstreamId.toHexString();
    project.activeFlowRun = {
      flowRunId: "flow-active", status: "running", currentWave: 2, totalWaves: 2,
      waveIndex: 1, waves: [["text"], ["img"]], activeWaveJobIds: [upstreamId.toHexString()],
      failedNodeIds: [], startedAt: new Date(), updatedAt: new Date(),
    };
    const catalog = [{ id: nodes[2]!.data.modelId, providerModelId: nodes[2]!.data.modelId, inputs: [{ id: "startImage", required: true }], output: { type: "video" } }] as unknown as import("@/model/canvas-model").CanvasModelSpec[];
    let appends = 0;
    let submissions = 0;
    let upstreamStatus: CanvasJob["status"] = "running";
    const deps = {
      getCatalog: async () => catalog,
      findCanvasProject: async () => structuredClone(project),
      requestFlowNode: async (_id: ObjectId, _uid: string, _flow: string, nodeId: string, waitingOn: string[]) => {
        appends += 1;
        project.activeFlowRun!.requestedNodeIds = [nodeId];
        project.activeFlowRun!.waitForNodeIds = waitingOn;
        project.activeFlowRun!.requestRevision = 1;
        project.nodes[2]!.data.status = "queued";
        return true;
      },
      claimFlowStep: async () => true,
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => { project.activeFlowRun = run; },
      findCanvasJobsByIds: async () => [{ _id: upstreamId, nodeId: "img", status: upstreamStatus }] as CanvasJob[],
      findFlowNodeJobs: async () => [] as CanvasJob[],
      submitNodeQueued: async () => {
        submissions += 1;
        assert.equal(project.nodes[0]!.data.outputUrl, "https://blob.example/fresh.png");
        return { ok: true as const, job: { _id: new ObjectId(), nodeId: "vid", status: "completed" } as CanvasJob, creditUsd: 9 };
      },
    };
    const input = { clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeId: "vid" };
    assert.equal((await startCanvasNodeAfterUpstream(input, deps))?.ok, true);
    assert.equal((await startCanvasNodeAfterUpstream(input, deps))?.ok, true);
    assert.equal(appends, 1);
    project.activeFlowRun!.waves.push(["vid"]);
    project.activeFlowRun!.requestedNodeIds = [];
    assert.equal((await startCanvasNodeAfterUpstream(input, deps))?.ok, true);
    assert.equal(appends, 1);
    project.activeFlowRun!.waves.pop();
    project.activeFlowRun!.requestedNodeIds = ["vid"];
    const task: WorkerTask = { _id: new ObjectId(), kind: "canvas_flow", lane: "cpu", status: "in_progress",
      targetId: input.canvasId, payload: { clerkUserId: "user-1", flowRunId: "flow-active" },
      attempts: 1, maxAttempts: 5, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date() };
    await executeCanvasFlowTask(task, deps);
    assert.equal(submissions, 0);
    assert.deepEqual(project.activeFlowRun!.waves, [["text"], ["img"], ["vid"]]);
    upstreamStatus = "completed";
    project.nodes[0]!.data.status = "completed";
    project.nodes[0]!.data.outputUrl = "https://blob.example/fresh.png";
    await executeCanvasFlowTask(task, deps);
    await executeCanvasFlowTask(task, deps);
    assert.equal(submissions, 1);
    assert.equal(project.activeFlowRun!.status, "completed");

    // A stopped scheduler never submits a waiting target.
    project.activeFlowRun!.status = "stopped";
    await executeCanvasFlowTask(task, deps);
    assert.equal(submissions, 1);

    // An appended request depends on this run's writer, not an external observer.
    project.nodes[0]!.data.status = "failed";
    project.activeFlowRun = { ...project.activeFlowRun!, status: "running", waveIndex: 1, settledNodeIds: [],
      activeWaveJobIds: [upstreamId.toHexString()], failedNodeIds: [] };
    upstreamStatus = "failed";
    const failed: string[] = [];
    await executeCanvasFlowTask(task, { ...deps, markNodeFailed: async (_id, _uid, nodeId) => { failed.push(nodeId); } });
    assert.deepEqual(failed, ['vid']);
    assert.deepEqual(project.activeFlowRun!.blockedNodeIds, ['vid']);
    assert.equal(project.activeFlowRun!.status, "failed");
    project.nodes[0]!.data.status = "completed";
    await executeCanvasFlowTask(task, deps);
    assert.equal(submissions, 1);
  });

  it("waits without submitting an idle or failed input, even with an old preview", async () => {
    const project = makeProject(structuredClone(nodes), edges);
    const source = project.nodes[0]!.data;
    source.status = "idle";
    const input = { clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeId: "vid" };
    const deps = {
      getCatalog: async () => [{ id: nodes[2]!.data.modelId, providerModelId: nodes[2]!.data.modelId, inputs: [], output: { type: "video" } }] as unknown as import("@/model/canvas-model").CanvasModelSpec[],
      findCanvasProject: async () => ({ ...project }),
      setActiveFlowRun: async (_id: ObjectId, _uid: string, run: CanvasFlowRunState) => { project.activeFlowRun = run; },
      scheduleFlowTask: () => {}, claimFlowStep: async () => true,
      submitNodeQueued: async () => assert.fail("no submissions while waiting"),
      markNodeFailed: async () => assert.fail("no inherited failures"),
    };
    const result = await startCanvasNodeAfterUpstream(input, deps);
    assert.ok(result?.ok);
    const task: WorkerTask = {
      _id: new ObjectId(), kind: "canvas_flow", lane: "cpu", status: "in_progress",
      targetId: input.canvasId, payload: { flowRunId: result.activeFlowRun.flowRunId, clerkUserId: input.clerkUserId },
      attempts: 1, maxAttempts: 5, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    };
    assert.equal((await executeCanvasFlowTask(task, deps)).outcome, "requeue");
    assert.equal(await startCanvasNodeAfterUpstream({ ...input, nodeId: "img" }, deps), null);
    source.status = "failed";
    source.outputUrl = "old.png";
    assert.deepEqual(busyUpstreamModelIds(project.nodes, edges, "vid"), ["img"]);
    assert.equal((await executeCanvasFlowTask(task, deps)).outcome, "requeue");
  });

  it("preserves required prompt validation while an image is running", async () => {
    const project = makeProject(nodes, edges);
    let appended = false;
    const result = await startCanvasNodeAfterUpstream(
      { clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeId: "vid" },
      {
        findCanvasProject: async () => project,
        getCatalog: async () => [{ id: nodes[2]!.data.modelId, providerModelId: nodes[2]!.data.modelId, inputs: [{ id: "prompt", required: true }], output: { type: "video" } }] as unknown as import("@/model/canvas-model").CanvasModelSpec[],
        requestFlowNode: async () => { appended = true; return true; },
      },
    );
    assert.equal(result?.ok, false);
    if (result && !result.ok) assert.match(result.error, /prompt/);
    assert.equal(appended, false);
  });

  for (const status of ["idle", "running", "failed"] as const) it(`observes ${status} external parents in a scoped run`, async () => {
    const project = makeProject(structuredClone(nodes), edges);
    project.nodes[0]!.data.status = status;
    const res = await startCanvasFlowRun({ clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeIds: ["vid"] }, {
      findCanvasProject: async () => project, setActiveFlowRun: async () => true, scheduleFlowTask: () => {},
    });
    assert.ok(res.ok);
    assert.deepEqual(res.activeFlowRun.waves, [["img"], ["vid"]]);
    assert.deepEqual(res.activeFlowRun.waitForNodeIds, ["img"]);
  });

  it("accepts a completed text output without a media URL", () => {
    const text: CanvasNode = { ...nodes[0]!, data: { status: "completed", text: "ready" } };
    const textEdges = edges.filter(edge => edge.source === text.id).map(edge => ({ ...edge, targetHandle: 'prompt' }));
    assert.deepEqual(busyUpstreamModelIds([text], textEdges, "vid"), []);
    // A wiped URL does not make the remaining text of an old version current.
    text.data.staleOutputUrl = "old.txt";
    assert.deepEqual(busyUpstreamModelIds([text], textEdges, "vid"), ["img"]);
  });

  it("returns null when nothing upstream is running", async () => {
    const project = makeProject([nodes[1]!, nodes[2]!], [edges[1]!]);
    const res = await startCanvasNodeAfterUpstream(
      { clerkUserId: "user-1", canvasId: project._id.toHexString(), nodeId: "vid" },
      { findCanvasProject: async () => ({ ...project }) },
    );
    assert.equal(res, null);
  });
});

describe("filterFlowWaves", () => {
  it("keeps only group members and drops empty waves", () => {
    assert.deepEqual(
      filterFlowWaves([["a", "x"], ["y"], ["b"]], ["a", "b"]),
      [["a"], ["b"]],
    );
  });
});

describe("flow concurrency, abort safety, and idempotency", () => {
  it("rejects startCanvasFlowRun when another flow is already running", async () => {
    const project = makeProject([
      { id: "a", type: "model", position: { x: 0, y: 0 }, data: { modelId: "scro:tts", prompt: "hi" } },
    ]);
    project.activeFlowRun = {
      flowRunId: "flow-existing",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["a"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };
    const res = await startCanvasFlowRun(
      { clerkUserId: "user-1", canvasId: project._id.toHexString() },
      { findCanvasProject: async () => ({ ...project }) },
    );
    assert.equal(res.ok, false);
  });

  it("stops cleanly when setActiveFlowRun rejects because flow was stopped mid-step", async () => {
    const project = makeProject([
      { id: "a", type: "model", position: { x: 0, y: 0 }, data: { modelId: "scro:tts", prompt: "hi" } },
    ]);
    project.activeFlowRun = {
      flowRunId: "flow-race",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["a"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };
    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-race", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        claimFlowStep: async () => true,
        submitNodeQueued: async ({ nodeId }) => ({
          ok: true,
          job: {
            _id: new ObjectId(),
            clerkUserId: "user-1",
            canvasId: project._id,
            nodeId,
            provider: "scro",
            modelId: "scro:tts",
            providerModelId: "tts",
            status: "queued",
            inputSnapshot: {},
            chargedUsd: 0.02,
            outputKind: "audio",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          creditUsd: 9,
        }),
        // Simulates user pressing Stop Flow while submitNodeQueued was in flight.
        setActiveFlowRun: async () => false,
      },
    );
    assert.equal(res.outcome, "completed");
    if (res.outcome === "completed") assert.equal(res.stage, "flow_aborted");
  });

  it("adopts existing (flowRunId, nodeId) job instead of submitting twice on step retry", async () => {
    const project = makeProject([
      { id: "a", type: "model", position: { x: 0, y: 0 }, data: { modelId: "scro:tts", prompt: "hi" } },
    ]);
    const existingJobId = new ObjectId();
    project.activeFlowRun = {
      flowRunId: "flow-idem",
      status: "running",
      currentWave: 1,
      totalWaves: 1,
      waveIndex: 0,
      waves: [["a"]],
      activeWaveJobIds: [],
      failedNodeIds: [],
      aborted: false,
      startedAt: new Date(),
      updatedAt: new Date(),
    };
    let submitCalls = 0;
    const res = await executeCanvasFlowTask(
      {
        _id: new ObjectId(),
        kind: "canvas_flow",
        lane: "cpu",
        status: "in_progress",
        targetId: project._id.toHexString(),
        payload: { flowRunId: "flow-idem", clerkUserId: "user-1" },
        attempts: 1,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        findCanvasProject: async () => ({ ...project }),
        claimFlowStep: async () => true,
        findFlowNodeJobs: async () => [
          {
            _id: existingJobId,
            clerkUserId: "user-1",
            canvasId: project._id,
            nodeId: "a",
            flowRunId: "flow-idem",
            provider: "scro",
            modelId: "scro:tts",
            providerModelId: "tts",
            status: "running",
            inputSnapshot: {},
            chargedUsd: 0.02,
            outputKind: "audio",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        submitNodeQueued: async () => {
          submitCalls += 1;
          return { ok: false, error: "must not resubmit" };
        },
        setActiveFlowRun: async (_id, _uid, run) => {
          project.activeFlowRun = run;
          return true;
        },
      },
    );
    assert.equal(submitCalls, 0);
    assert.equal(res.outcome, "requeue");
    assert.deepEqual(project.activeFlowRun?.activeWaveJobIds, [existingJobId.toHexString()]);
  });
});
