import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasJob, CanvasNode, CanvasProject } from "@/model/canvas";
import type { CanvasRuntimeDeps } from "@/service/canvas/execution/runtime";
import {
  pollCanvasFlowForClient,
  pollCanvasJobsForClient,
  runCanvasFlowWithPreSave,
  runCanvasNodeWithPreSave,
} from "@/service/canvas/execution/runtime";

// Persisted graph fixtures keep planning real while isolating storage and paid execution.
function affectedModel(id: string, data: CanvasNode["data"] = {}): CanvasNode {
  return { id, type: "model", position: { x: 0, y: 0 }, data: {
    modelId: "test:model", status: "completed", outputUrl: `https://blob/${id}`, ...data,
  } };
}

function affectedRuntimeFixture(nodes: CanvasNode[]) {
  const now = new Date();
  const project: CanvasProject = {
    _id: new ObjectId(), clerkUserId: "user-1", title: "Affected run", nodes, edges: [],
    viewport: { x: 0, y: 0, zoom: 1 }, createdAt: now, updatedAt: now,
  };
  const started: Array<Parameters<CanvasRuntimeDeps["startCanvasFlowRun"]>[0]> = [];
  const deps: Partial<CanvasRuntimeDeps> = {
    findCanvasProject: async () => project,
    startCanvasFlowRun: async (input) => {
      started.push(input);
      return { ok: true, activeFlowRun: {
        flowRunId: "affected", status: "running", waveIndex: 0, waves: [input.nodeIds ?? []],
        currentWave: 0, totalWaves: 1, activeWaveJobIds: [], failedNodeIds: [], startedAt: now, updatedAt: now,
      } };
    },
    readUserCreditUsd: async () => 10,
  };
  return { project, started, deps, input: {
    clerkUserId: "user-1", canvasId: project._id.toHexString(), affectedOnly: true,
  } };
}

describe("affected-only canvas runtime", () => {
  it("uses the confirmed scope and ignores client rerun flags", async () => {
    const fixture = affectedRuntimeFixture([
      affectedModel("stale", { staleOutputUrl: "https://blob/stale" }), affectedModel("healthy"),
    ]);
    const result = await runCanvasFlowWithPreSave({
      ...fixture.input, nodeIds: ["stale"], rerunAll: true, rerunNodeIds: ["healthy"],
    }, fixture.deps);
    assert.equal(result.ok, true);
    assert.deepEqual(fixture.started, [{
      clerkUserId: "user-1", canvasId: fixture.input.canvasId, nodeIds: ["stale"], rerunNodeIds: ["stale"],
    }]);
  });

  it("allows a server plan that narrowed since confirmation", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("missing", { outputUrl: undefined }), affectedModel("settled")]);
    const result = await runCanvasFlowWithPreSave({ ...fixture.input, nodeIds: ["missing", "settled"] }, fixture.deps);
    assert.equal(result.ok, true);
    assert.deepEqual(fixture.started[0]?.nodeIds, ["missing"]);
  });

  it("rejects stale confirmation when a new affected node would expand paid work", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("old", { outputUrl: undefined }), affectedModel("new", { outputUrl: undefined })]);
    const result = await runCanvasFlowWithPreSave({ ...fixture.input, nodeIds: ["old"] }, fixture.deps);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /重新.*預覽/);
    assert.equal(fixture.started.length, 0);
  });

  it("requires confirmed nodeIds before starting affected work", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("missing", { outputUrl: undefined })]);
    const result = await runCanvasFlowWithPreSave(fixture.input, fixture.deps);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /預覽/);
    assert.equal(fixture.started.length, 0);
  });

  it("rejects blocked plans even when some independent work could run", async () => {
    const fixture = affectedRuntimeFixture([
      affectedModel("busy", { status: "running" }), affectedModel("target", { outputUrl: undefined }),
      affectedModel("independent", { outputUrl: undefined }),
    ]);
    fixture.project.edges = [{ id: "busy-target", source: "busy", target: "target", sourceHandle: "output", targetHandle: "input" }];
    const result = await runCanvasFlowWithPreSave({ ...fixture.input, nodeIds: ["independent", "target"] }, fixture.deps);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /阻擋|執行中|無法執行/);
    assert.equal(fixture.started.length, 0);
  });

  it("rejects empty plans and missing persisted projects", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("healthy")]);
    const empty = await runCanvasFlowWithPreSave({ ...fixture.input, nodeIds: ["healthy"] }, fixture.deps);
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.match(empty.error, /沒有.*節點/);
    fixture.deps.findCanvasProject = async () => null;
    const missing = await runCanvasFlowWithPreSave(fixture.input, fixture.deps);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.match(missing.error, /找不到畫布/);
    const invalid = await runCanvasFlowWithPreSave({ ...fixture.input, canvasId: "invalid" }, fixture.deps);
    assert.equal(invalid.ok, false);
    assert.equal(fixture.started.length, 0);
  });

  it("returns a useful error for planner cycles without starting work", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("loop", { outputUrl: undefined })]);
    fixture.project.edges = [{ id: "loop", source: "loop", target: "loop", sourceHandle: "output", targetHandle: "input" }];
    const result = await runCanvasFlowWithPreSave({ ...fixture.input, nodeIds: ["loop"] }, fixture.deps);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /循環/);
    assert.equal(fixture.started.length, 0);
  });

  it("rereads the persisted merged graph after presave before checking confirmation", async () => {
    const fixture = affectedRuntimeFixture([affectedModel("old", { outputUrl: undefined })]);
    const before = { nodes: structuredClone(fixture.project.nodes), edges: [], groups: [] };
    const steps: string[] = [];
    fixture.deps.findCanvasProject = async () => { steps.push("read"); return fixture.project; };
    fixture.deps.commitGraphEdit = async () => {
      steps.push("merge");
      // Concurrent work survives the merge even though the local snapshot lacks it.
      fixture.project.nodes.push(affectedModel("concurrent", { outputUrl: undefined }));
      return { project: fixture.project, conflicts: 0, applied: true };
    };
    const result = await runCanvasFlowWithPreSave({
      ...fixture.input, before, nodes: before.nodes, edges: [], nodeIds: ["old"],
    }, fixture.deps);
    assert.deepEqual(steps, ["read", "merge", "read"]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /重新.*預覽/);
    assert.equal(fixture.started.length, 0);
  });
});

describe("service/canvas/runtime", () => {
  it("saves graph snapshot first and returns waitingForUpstream when wired upstream is busy", async () => {
    const savedCalls: Array<Record<string, unknown>> = [];
    let submitCalled = false;

    const res = await runCanvasNodeWithPreSave(
      {
        clerkUserId: "user-1",
        canvasId: new ObjectId().toHexString(),
        nodeId: "node-2",
        nodes: [],
        edges: [],
      },
      {
        findCanvasProject: async () => ({ clerkUserId: "user-1" } as CanvasProject),
        saveCanvasProject: async (_uid, _cid, patch) => {
          savedCalls.push(patch as Record<string, unknown>);
          return { _id: new ObjectId() } as CanvasProject;
        },
        startCanvasNodeAfterUpstream: async () => ({
          ok: true,
          waitingOn: ["node-1"],
          activeFlowRun: {
            flowRunId: "flow-up",
            status: "running",
            waveIndex: 0,
            waves: [["node-1"], ["node-2"]],
            currentWave: 0,
            totalWaves: 2,
            activeWaveJobIds: ["job-1"],
            failedNodeIds: [],
            startedAt: new Date(),
            updatedAt: new Date(),
          },
        }),
        submitCanvasNodeJob: async () => {
          submitCalled = true;
          throw new Error("should not submit immediately");
        },
        readUserCreditUsd: async () => 8.5,
      },
    );

    assert.equal(savedCalls.length, 1);
    assert.equal(submitCalled, false);
    assert.deepEqual(res, {
      ok: true,
      waitingForUpstream: true,
      activeFlowRun: {
        flowRunId: "flow-up",
        status: "running",
        waveIndex: 0,
        waves: [["node-1"], ["node-2"]],
        currentWave: 0,
        totalWaves: 2,
        activeWaveJobIds: ["job-1"],
        failedNodeIds: [],
        startedAt: res.ok && "waitingForUpstream" in res ? res.activeFlowRun.startedAt : new Date(),
        updatedAt: res.ok && "waitingForUpstream" in res ? res.activeFlowRun.updatedAt : new Date(),
      },
      creditUsd: 8.5,
    });
  });

  it('submits Run Anyway once without creating a wait even if the input changes', async () => {
    let attempts = 0;
    const outdatedInputs = [{ id: 'img', outputUrl: 'old.png' }];
    const result = await runCanvasNodeWithPreSave({
      clerkUserId: 'user-1', canvasId: new ObjectId().toHexString(), nodeId: 'child', outdatedInputs,
    }, {
      startCanvasNodeAfterUpstream: async () => assert.fail('unexpected wait'),
      submitCanvasNodeJob: async input => {
        attempts++;
        assert.deepEqual(input.outdatedInputs, outdatedInputs);
        return { ok: false, code: 'INVALID_INPUTS', upstreamPending: true, error: 'Input changed' };
      },
    });
    assert.equal(result.ok, false);
    assert.equal(attempts, 1);
  });

  it("queues a single Run if an input becomes outdated between admission and submission", async () => {
    let attempts = 0;
    const result = await runCanvasNodeWithPreSave({
      clerkUserId: "user-1", canvasId: new ObjectId().toHexString(), nodeId: "child",
    }, {
      startCanvasNodeAfterUpstream: async () => attempts === 0 ? null : {
        ok: true, waitingOn: ["source"], activeFlowRun: {
          flowRunId: "wait", status: "running", waveIndex: 0, waves: [["source"], ["child"]],
          currentWave: 1, totalWaves: 2, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date(),
        },
      },
      submitCanvasNodeJob: async () => {
        attempts++;
        return { ok: false, code: "INVALID_INPUTS", upstreamPending: true, error: "Input changed" };
      },
      readUserCreditUsd: async () => 10,
    });
    assert.ok(result.ok && "waitingForUpstream" in result);
    assert.equal(attempts, 1);
  });

  it("reads DB jobs directly in worker-queue-only mode and delegates to pollCanvasJobs in local mode", async () => {
    const canvasId = new ObjectId();
    const jobId = new ObjectId();
    const sampleJob: CanvasJob = {
      _id: jobId,
      clerkUserId: "user-1",
      canvasId,
      nodeId: "n1",
      provider: "openrouter",
      modelId: "openrouter:m1",
      providerModelId: "m1",
      status: "running",
      inputSnapshot: {},
      chargedUsd: 0.135,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    let pollExecutorCalled = false;
    const workerRes = await pollCanvasJobsForClient(
      {
        clerkUserId: "user-1",
        canvasId: canvasId.toHexString(),
        jobIds: [jobId.toHexString(), "invalid-id"],
      },
      {
        shouldUseWorkerQueueOnly: () => true,
        findJobsByIds: async () => [sampleJob],
        readUserCreditUsd: async () => 12.25,
        pollCanvasJobs: async () => {
          pollExecutorCalled = true;
          return { jobs: [], creditUsd: 0 };
        },
      },
    );
    assert.equal(pollExecutorCalled, false);
    assert.equal(workerRes.jobs.length, 1);
    assert.equal(workerRes.creditUsd, 12.25);

    const localRes = await pollCanvasJobsForClient(
      {
        clerkUserId: "user-1",
        canvasId: canvasId.toHexString(),
        jobIds: [jobId.toHexString()],
      },
      {
        shouldUseWorkerQueueOnly: () => false,
        pollCanvasJobs: async () => {
          pollExecutorCalled = true;
          return { jobs: [{ ...sampleJob, status: "completed" }], creditUsd: 12.25 };
        },
      },
    );
    assert.equal(pollExecutorCalled, true);
    assert.equal(localRes.jobs[0]?.status, "completed");
  });

  it("steps active flow waves in-process during local dev polling and heals finished runs", async () => {
    const canvasId = new ObjectId();
    const steps: string[] = [];
    const baseProject: CanvasProject = {
      _id: canvasId,
      clerkUserId: "user-1",
      title: "Demo",
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      activeFlowRun: {
        flowRunId: "flow-1",
        status: "running",
        waveIndex: 0,
        waves: [["n1"]],
        currentWave: 0,
        totalWaves: 1,
        activeWaveJobIds: ["job-a"],
        failedNodeIds: [],
        startedAt: new Date(),
        updatedAt: new Date(),
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const res = await pollCanvasFlowForClient(
      { clerkUserId: "user-1", canvasId: canvasId.toHexString() },
      {
        shouldUseWorkerQueueOnly: () => false,
        findCanvasProject: async () => baseProject,
        pollCanvasJobs: async () => {
          steps.push("poll-wave-jobs");
          return { jobs: [], creditUsd: 5 };
        },
        executeCanvasFlowTask: async () => {
          steps.push("step-flow");
          return { outcome: "completed" };
        },
        healFinishedCanvasRuns: async (_uid, _cid, nodes) => {
          steps.push("heal-nodes");
          return nodes;
        },
        readUserCreditUsd: async () => 5,
      },
    );

    assert.deepEqual(steps, ["poll-wave-jobs", "step-flow", "heal-nodes"]);
    assert.equal(res.creditUsd, 5);
    assert.equal(res.activeFlowRun?.flowRunId, "flow-1");

    // A scoped flow waits for an external input without disabling its Run button.
    baseProject.nodes = ["source", "n1"].map(id => ({ id, type: "model", position: { x: 0, y: 0 }, data: { status: "idle" } }));
    baseProject.edges = [{ id: "wire", source: "source", sourceHandle: "output", target: "n1", targetHandle: "startImage" }];
    Object.assign(baseProject.activeFlowRun!, { waves: [["source"], ["n1"]], waitForNodeIds: ["source"], activeWaveJobIds: [] });
    const waiting = await pollCanvasFlowForClient({ clerkUserId: "user-1", canvasId: canvasId.toHexString() }, {
      shouldUseWorkerQueueOnly: () => true, findCanvasProject: async () => baseProject,
      healFinishedCanvasRuns: async (_uid, _cid, nodes) => nodes, readUserCreditUsd: async () => 5,
    });
    assert.deepEqual(waiting.nodes.map(n => n.data.status), ["idle", "queued"]);

    const secondary = { ...baseProject.activeFlowRun!, flowRunId: 'parallel-b', runnerUserId: 'editor', waves: [['n2']], activeWaveJobIds: ['job-b'] };
    baseProject.parallelFlowRuns = { 'parallel-b': secondary };
    const stepped: unknown[] = [];
    const concurrent = await pollCanvasFlowForClient({ clerkUserId: 'user-1', canvasId: canvasId.toHexString() }, {
      shouldUseWorkerQueueOnly: () => false, findCanvasProject: async () => baseProject,
      pollCanvasJobs: async () => ({ jobs: [], creditUsd: 5 }),
      executeCanvasFlowTask: async task => {
        stepped.push(task.payload);
        if (task.payload?.flowRunId === 'flow-1') baseProject.activeFlowRun!.status = 'completed';
        return { outcome: 'completed' };
      },
      healFinishedCanvasRuns: async (_uid, _cid, nodes) => nodes, readUserCreditUsd: async () => 5,
    });
    assert.deepEqual(stepped, [{ flowRunId: 'flow-1', clerkUserId: 'user-1' }, { flowRunId: 'parallel-b', clerkUserId: 'editor' }]);
    assert.deepEqual(concurrent.activeFlowRuns, [secondary]);
    assert.equal(concurrent.activeFlowRun?.flowRunId, 'parallel-b');
    secondary.status = 'failed';
    secondary.updatedAt = new Date(baseProject.activeFlowRun!.updatedAt.getTime() + 1000);
    const settled = await pollCanvasFlowForClient({ clerkUserId: 'user-1', canvasId: canvasId.toHexString() }, {
      shouldUseWorkerQueueOnly: () => true, findCanvasProject: async () => baseProject,
      healFinishedCanvasRuns: async (_uid, _cid, nodes) => nodes, readUserCreditUsd: async () => 5,
    });
    assert.deepEqual(settled.activeFlowRuns, []);
    assert.equal(settled.activeFlowRun?.status, 'failed');
  });

  it("saves graph snapshot before starting a flow run", async () => {
    let saved = false;
    const res = await runCanvasFlowWithPreSave(
      {
        clerkUserId: "user-1",
        canvasId: new ObjectId().toHexString(),
        nodes: [],
        rerunAll: true,
      },
      {
        findCanvasProject: async () => ({ clerkUserId: "user-1" } as CanvasProject),
        saveCanvasProject: async () => {
          saved = true;
          return { _id: new ObjectId() } as CanvasProject;
        },
        startCanvasFlowRun: async () => ({
          ok: true,
          activeFlowRun: {
            flowRunId: "flow-9",
            status: "running",
            waveIndex: 0,
            waves: [["n1"]],
            currentWave: 0,
            totalWaves: 1,
            activeWaveJobIds: [],
            failedNodeIds: [],
            startedAt: new Date(),
            updatedAt: new Date(),
          },
        }),
        readUserCreditUsd: async () => 3.5,
      },
    );

    assert.equal(saved, true);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.creditUsd, 3.5);
      assert.equal(res.activeFlowRun.flowRunId, "flow-9");
    }
  });
});
