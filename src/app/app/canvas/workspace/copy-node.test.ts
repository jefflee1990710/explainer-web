import assert from "node:assert/strict";
import test from "node:test";
import { copyCanvasNode } from "./copy-node";
import type { CanvasNode } from "@/model/canvas";

test("copies content independently and resets active job and planning state", () => {
  const source: CanvasNode = {
    id: "source", type: "model", position: { x: 10, y: 20 },
    data: { modelId: "model", prompt: "Keep me", status: "running", lastJobId: "job", lastError: "error", lastCostUsd: 1, outputUrl: "https://example.com/video.mp4", toolParams: { planStatus: "planning", planError: "error", nested: { value: 1 } } },
  };
  const copy = copyCanvasNode(source, "copy");
  assert.equal(copy.id, "copy");
  assert.deepEqual(copy.position, { x: 58, y: 68 });
  assert.equal(copy.data.prompt, "Keep me");
  assert.equal(copy.data.outputUrl, source.data.outputUrl);
  assert.equal(copy.data.status, "completed");
  for (const key of ["lastJobId", "lastError", "lastCostUsd"]) assert.equal(key in copy.data, false);
  assert.equal(copy.data.toolParams?.planStatus, undefined);
  assert.notEqual(copy.data.toolParams?.nested, source.data.toolParams?.nested);
  assert.equal(source.data.toolParams?.planStatus, "planning");
  assert.equal(source.data.status, "running");
});

test("copies each node kind and resets a queued node without output to idle", () => {
  for (const type of ["media", "prompt", "model", "character", "settings"] as const) {
    const source: CanvasNode = { id: "source", type, position: { x: 0, y: 0 }, data: { status: "queued" } };
    const copy = copyCanvasNode(source, "copy");
    assert.equal(copy.type, type);
    assert.equal(copy.data.status, "idle");
  }
});
