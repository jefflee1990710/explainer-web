import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import { canvasNodeDataSchema } from '@/model/canvas';
import { canvasIssue } from '@/service/canvas/core/execution-issue';
import { applyRememberedJobOutput } from '@/service/canvas/core/stale-outputs';
import { adoptServerPreview } from '@/service/canvas/core/graph';
import type { CanvasJob, CanvasProject } from "@/model/canvas";
import {
  serializeCanvasFlowRun,
  serializeCanvasJob,
  serializeCanvasNodes,
  serializeCanvasProject,
  serializeCanvasProjectSummary,
} from "@/presentation/serialize/canvas";

describe("presentation/serialize/canvas", () => {
  it('carries actual receipts through the job DTO and saves only server-rehydratable data', () => {
    const id = new ObjectId('6b2ba2bf925a7bb64088be2c');
    const base = { _id:id, canvasId:new ObjectId(), nodeId:'m', provider:'openrouter', modelId:'test', providerModelId:'test',
      status:'failed', chargedUsd:0.12, error:'timeout', refundedAt:new Date(), createdAt:new Date(), updatedAt:new Date() } as CanvasJob;
    for (const refundedUsd of [0, 0.12, undefined]) {
      const dto = serializeCanvasJob({ ...base, refundedUsd });
      const data = applyRememberedJobOutput({}, {status:dto.status, lastJobId:dto.id, lastCostUsd:dto.chargedUsd,
        lastError:dto.error, ...(dto.refundedUsd !== undefined ? {lastRefundJobId:dto.id,lastRefundedUsd:dto.refundedUsd} : {})});
      assert.equal(canvasIssue(data).billing, refundedUsd === 0 ? 'not_charged' : refundedUsd === 0.12 ? 'refunded' : 'refund_unconfirmed');
      const saved = canvasNodeDataSchema.parse(data);
      assert.equal(saved.lastRefundJobId, undefined);
      assert.equal(saved.lastRefundedUsd, undefined);
      const adopted = adoptServerPreview({data:saved}, {data});
      assert.equal(canvasIssue(adopted.data).billing, canvasIssue(data).billing);
    }
  });
  it('redacts saved and polled node errors without mutating internal diagnostics', () => {
    const node = {id:'m', type:'model' as const, position:{x:0,y:0}, data:{lastError:'timeout https://private?SECRET'}};
    const safe = serializeCanvasNodes([node]);
    assert.equal(safe[0].data.lastError, 'TIMEOUT');
    assert.match(node.data.lastError, /SECRET/);
    assert.deepEqual(serializeCanvasNodes(safe), safe);
  });
  it("derives viewer capability without exposing owner identity or personal folders", () => {
    const project: CanvasProject = { _id: new ObjectId(), clerkUserId: "owner-secret", editorUserIds: ["editor"], folderId: new ObjectId(), title: "Shared", viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [], createdAt: new Date(), updatedAt: new Date() };
    const editor = serializeCanvasProjectSummary(project, "editor");
    const { _id, clerkUserId, title, folderId, createdAt, updatedAt } = project;
    const projected = serializeCanvasProjectSummary({ _id, clerkUserId, title, folderId, createdAt, updatedAt, nodeCount: 7 }, 'editor');
    assert.deepEqual(projected, { ...editor, nodeCount: 7 });
    assert.equal(editor.role, "editor");
    assert.equal(editor.folderId, undefined);
    assert.equal(JSON.stringify(editor).includes("owner-secret"), false);
    assert.equal(serializeCanvasProject(project, "editor").role, "editor");
    project.agentUndo = {messageId:'private-turn',userId:'owner-secret',delta:{nodes:[],edges:[],groups:[]}};
    assert.equal(serializeCanvasProject(project, 'editor').agentUndoId, undefined);
    assert.equal(serializeCanvasProject(project, 'owner-secret').agentUndoId, 'private-turn');
    assert.equal(serializeCanvasProjectSummary(project, "owner-secret").folderId, project.folderId!.toHexString());
  });
  it('exposes only pending writers and scopes waiting controls to the payer', () => {
    const run = { flowRunId: 'f', runnerUserId: 'payer', status: 'running' as const, currentWave: 2, totalWaves: 2,
      waves: [['done'], ['external', 'failed', 'settled', 'cut']], waveIndex: 1, failedNodeIds: ['failed'],
      settledNodeIds: ['settled'], waitForNodeIds: ['external'], requestedNodeIds: ['added'] };
    const dto = serializeCanvasFlowRun(run, 'payer');
    assert.deepEqual(dto.pendingNodeIds, ['cut', 'added']);
    assert.equal(dto.canResolveWait, true);
    assert.equal(serializeCanvasFlowRun(run, 'guest').canResolveWait, false);
    assert.equal(serializeCanvasFlowRun({ ...run, assistantApproval: { settings: '', costs: {} } }, 'payer').canResolveWait, false);
    assert.ok(!('runnerUserId' in dto));
  });

  it("serializes flow run state with defaulted failedNodeIds and optional error", () => {
    const dto = serializeCanvasFlowRun({
      flowRunId: "flow-1",
      status: "running",
      currentWave: 2,
      totalWaves: 4,
      failedNodeIds: ["n0"],
      error: "Clip failed",
    });

    assert.deepEqual(dto, {
      flowRunId: "flow-1",
      status: "running",
      currentWave: 2,
      totalWaves: 4,
      failedNodeIds: ["n0"],
      error: 'EXECUTION_FAILED',
    });
  });

  it("marks orphan busy nodes failed when no flow is running and preserves them when flow is running", () => {
    const baseProject: CanvasProject = {
      _id: new ObjectId("674500000000000000000001"),
      clerkUserId: "user_1",
      title: "Demo Canvas",
      thumbnailUrl: "https://blob.example/thumb.png",
      viewport: { x: 10, y: 20, zoom: 1.25 },
      nodes: [
        {
          id: "m1",
          type: "model",
          position: { x: 0, y: 0 },
          data: { modelId: "openrouter:bytedance-seed/seedream-5-0-pro", status: "running" },
        },
      ],
      edges: [],
      createdAt: new Date("2026-11-26T01:00:00.000Z"),
      updatedAt: new Date("2026-11-26T02:00:00.000Z"),
    };

    const idleSerialized = serializeCanvasProject(baseProject);
    assert.equal(idleSerialized.id, "674500000000000000000001");
    assert.equal(idleSerialized.nodes[0]?.data.status, "failed");
    assert.equal(idleSerialized.activeFlowRun, undefined);

    const runningSerialized = serializeCanvasProject({
      ...baseProject,
      activeFlowRun: {
        flowRunId: "flow-live",
        status: "running",
        currentWave: 1,
        totalWaves: 1,
        waveIndex: 0,
        waves: [["m1"]],
        activeWaveJobIds: [],
        failedNodeIds: [],
        startedAt: new Date("2026-11-26T01:30:00.000Z"),
        updatedAt: new Date("2026-11-26T01:30:00.000Z"),
      },
    });
    assert.equal(runningSerialized.nodes[0]?.data.status, "running");
    assert.equal(runningSerialized.activeFlowRun?.flowRunId, "flow-live");
    assert.deepEqual(runningSerialized.activeFlowRuns?.[0].nodeIds, ['m1']);
    const secondary = serializeCanvasProject({ ...baseProject, parallelFlowRuns: {
      'parallel-2': { flowRunId: 'parallel-2', status: 'running', runnerUserId: 'private-payer',
        waves: [['source'], ['m1']], waitForNodeIds: ['source'], requestedNodeIds: ['m2'],
        currentWave: 1, totalWaves: 2, waveIndex: 0, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() },
    } });
    assert.deepEqual(secondary.activeFlowRun?.nodeIds, ['m1', 'm2']);
    assert.equal(secondary.nodes[0].data.status, 'running');
    assert.doesNotMatch(JSON.stringify(secondary), /private-payer/);
  });

  it("serializes project summary and job DTOs with ISO timestamps", () => {
    const projectId = new ObjectId("674500000000000000000002");
    const folderId = new ObjectId("674500000000000000000003");
    const jobId = new ObjectId("674500000000000000000004");

    const summary = serializeCanvasProjectSummary({
      _id: projectId,
      clerkUserId: "user_1",
      title: "Summary Canvas",
      folderId,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        { id: "p1", type: "prompt", position: { x: 0, y: 0 }, data: { text: "hi" } },
      ],
      edges: [],
      createdAt: new Date("2026-11-26T03:00:00.000Z"),
      updatedAt: new Date("2026-11-26T04:00:00.000Z"),
    });

    assert.deepEqual(summary, {
      id: "674500000000000000000002",
      role: "owner",
      title: "Summary Canvas",
      nodeCount: 1,
      folderId: "674500000000000000000003",
      createdAt: "2026-11-26T03:00:00.000Z",
      updatedAt: "2026-11-26T04:00:00.000Z",
    });

    const job: CanvasJob = {
      _id: jobId,
      clerkUserId: "user_1",
      canvasId: projectId,
      nodeId: "m1",
      flowRunId: "flow-9",
      provider: "openrouter",
      modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
      providerModelId: "bytedance-seed/seedream-5-0-pro",
      presetId: "16:9",
      status: "completed",
      externalJobId: "ext-1",
      inputSnapshot: {},
      chargedUsd: 0.135,
      outputUrl: "https://blob.example/out.png",
      outputKind: "image",
      createdAt: new Date("2026-11-26T05:00:00.000Z"),
      updatedAt: new Date("2026-11-26T05:00:05.000Z"),
    };

    const failed = serializeCanvasJob({ ...job, status: 'failed', refundedAt: new Date(), error: '429 /tmp/private?token=secret' });
    assert.deepEqual(failed.issue, { code: 'RATE_LIMITED', retryable: true, billing: 'refund_unconfirmed', trace: jobId.toHexString() });
    assert.doesNotMatch(JSON.stringify(failed), /secret|private|refundedAt/);
    assert.deepEqual(serializeCanvasJob(job), {
      id: "674500000000000000000004",
      canvasId: "674500000000000000000002",
      nodeId: "m1",
      flowRunId: "flow-9",
      provider: "openrouter",
      modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
      providerModelId: "bytedance-seed/seedream-5-0-pro",
      presetId: "16:9",
      status: "completed",
      externalJobId: "ext-1",
      chargedUsd: 0.135,
      outputUrl: "https://blob.example/out.png",
      outputKind: "image",
      createdAt: "2026-11-26T05:00:00.000Z",
      updatedAt: "2026-11-26T05:00:05.000Z",
    });
  });
});
