import assert from "node:assert/strict";
import test from "node:test";
import { deriveCanvasFlowHeaderStatus, type FlowHeaderNode } from "./flow-header-status";

function node(id: string, status: string, lastError?: string): FlowHeaderNode {
  return {
    id,
    type: "model",
    data: { label: id, status, ...(lastError ? { lastError } : {}) },
  };
}

const base = {
  models: [],
  locale: "en",
  wave: { current: 4, total: 4 },
  runFailureIds: [] as string[],
};

test("a parent retry supersedes inherited failures but not independent failures", () => {
  const blocked = "上游節點失敗，這個節點沒有執行";
  const nodes = [node("parent", "running"), node("child", "failed", blocked), node("leaf", "failed", blocked), node("other", "failed", "decoder failed")];
  const edges = [{ source: "parent", target: "child" }, { source: "child", target: "leaf" }];
  const status = deriveCanvasFlowHeaderStatus({ ...base, nodes, edges, isFlowRunning: false, settled: null });
  assert.deepEqual(status?.failures.map(f => f.name), ["other"]);
});

test("frame grab explains missing output without exposing temporary paths", () => {
  const frame = node("frame", "failed", "ENOENT: no such file or directory, open '/tmp/canvas-ffmpeg-example/output.jpg'");
  frame.data.modelId = "ffmpeg:frame-grab";
  for (const [locale, hint] of [["en", /earlier time/], ["zh-TW", /較早的時間點/]] as const) {
    const result = deriveCanvasFlowHeaderStatus({ ...base, locale, nodes: [frame], isFlowRunning: false, settled: null });
    assert.match(result!.failures[0]!.error!, hint);
    assert.doesNotMatch(result!.failures[0]!.error!, /ENOENT|\/tmp/);
  }
});

test("finished flow pill follows cards that are still failed", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "failed", "timeout"), node("b", "completed"), node("c", "failed", "refunded")],
    isFlowRunning: false,
    settled: "finished",
  });
  assert.equal(status?.status, "failed");
  assert.equal(status?.scope, "flow");
  assert.equal(status?.failedCount, 2);
  assert.deepEqual(
    status?.failures.map((failure) => failure.name),
    ["a", "c"],
  );
});

test("pill turns finished once every failed card has recovered", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "completed"), node("b", "completed")],
    isFlowRunning: false,
    settled: "finished",
  });
  assert.equal(status?.status, "completed");
  assert.equal(status?.failedCount, 0);
});

test("a card retry replaces the finished summary with the live running count", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "running"), node("b", "failed", "old"), node("c", "queued")],
    isFlowRunning: false,
    settled: "finished",
  });
  assert.equal(status?.status, "running");
  assert.equal(status?.scope, "nodes");
  assert.equal(status?.current, 2);
  assert.equal(status?.failedCount, 1);
  assert.match(status!.failures[0].error!, /EXECUTION_FAILED/);
});

test("an active flow reports this run's failures, not leftover card failures", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "failed", "previous"), node("b", "queued")],
    isFlowRunning: true,
    settled: null,
    wave: { current: 1, total: 4 },
    runFailureIds: [],
  });
  assert.equal(status?.status, "running");
  assert.equal(status?.scope, "flow");
  assert.equal(status?.current, 1);
  assert.equal(status?.failedCount, 0);
});

test("an active flow lists failures recorded by this run", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "failed", "this run"), node("b", "running")],
    isFlowRunning: true,
    settled: null,
    wave: { current: 2, total: 4 },
    runFailureIds: ["a"],
  });
  assert.equal(status?.failedCount, 1);
  assert.match(status!.failures[0].error!, /EXECUTION_FAILED/);
});

test("stop keeps the cards that are still failed", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "failed", "stopped mid-run"), node("b", "idle")],
    isFlowRunning: false,
    settled: "stopped",
  });
  assert.equal(status?.status, "stopped");
  assert.equal(status?.failedCount, 1);
  assert.match(status!.failures[0].error!, /EXECUTION_FAILED/);
});

test("stop with no remaining failures shows stopped", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "completed"), node("b", "idle")],
    isFlowRunning: false,
    settled: "stopped",
  });
  assert.equal(status?.status, "stopped");
});

test("a failed card with no flow yet still shows the current failure", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "failed", "credit")],
    isFlowRunning: false,
    settled: null,
    wave: null,
  });
  assert.equal(status?.status, "failed");
  assert.equal(status?.scope, "nodes");
  assert.equal(status?.failedCount, 1);
});

test("waiting alone supersedes a finished wave or a stale queued card", () => {
  for (const isFlowRunning of [true, false]) {
    const status = deriveCanvasFlowHeaderStatus({
      ...base, isFlowRunning, settled: "finished", nodes: [node("a", "queued")],
      waits: new Map([["a", { flowRunId: "flow", blockers: [], canResolve: true }]]),
    });
    assert.equal(status?.status, "waiting");
    assert.deepEqual(status?.counts, { running: 0, queued: 0, waiting: 1, attention: 0 });
  }
});

test("an untouched canvas has no flow pill", () => {
  const status = deriveCanvasFlowHeaderStatus({
    ...base,
    nodes: [node("a", "idle"), { id: "media", type: "media", data: {} }],
    isFlowRunning: false,
    settled: null,
    wave: null,
  });
  assert.equal(status, null);
});
