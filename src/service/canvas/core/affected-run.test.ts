import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CanvasEdge, CanvasNode, CanvasNodeData } from "@/model/canvas";
import { planAffectedRun } from "@/service/canvas/core/affected-run";
import { directorParams } from "@/service/canvas/directors/explainer-director";

function model(id: string, data: CanvasNodeData = {}): CanvasNode {
  return { id, type: "model", position: { x: 0, y: 0 }, data: {
    modelId: "test:model", status: "completed", outputUrl: `https://blob/${id}`, ...data,
  } };
}

function passive(id: string, type: CanvasNode["type"] = "prompt", data: CanvasNodeData = {}): CanvasNode {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function edge(source: string, target: string): CanvasEdge {
  return { id: `${source}->${target}`, source, target, sourceHandle: "output", targetHandle: "input" };
}

function director(changed: boolean): CanvasNode {
  const node = model("director", {
    modelId: "scro:explainer", prompt: "Original", toolParams: { plannerMode: true }, outputUrl: undefined,
  });
  return { ...node, data: { ...node.data, prompt: changed ? "Changed" : "Original", toolParams: {
    ...node.data.toolParams,
    plan: { plannerVideoId: "video", plannedWith: directorParams(node), clips: [
      { clipNumber: 1, framePrompt: "frame", videoPrompt: "motion", spokenLine: "line", durationSeconds: 6, refUrls: [] },
    ] },
  } } };
}

const empty = { nodeIds: [], rerunNodeIds: [], blockedNodeIds: [] };

describe("planAffectedRun", () => {
  it("leaves healthy completed branches and an empty graph alone", () => {
    assert.deepEqual(planAffectedRun([], []), empty);
    assert.deepEqual(planAffectedRun([model("a"), model("b")], [edge("a", "b")]), empty);
  });

  it("refreshes stale seeds and all finished descendants while reusing healthy ancestors", () => {
    const nodes = [model("frame"), model("voice"), model("video", { staleOutputUrl: "https://blob/video" }), model("mux"), model("unrelated")];
    assert.deepEqual(planAffectedRun(nodes, [edge("frame", "video"), edge("video", "mux"), edge("voice", "mux")]), {
      nodeIds: ["video", "mux"], rerunNodeIds: ["video", "mux"], blockedNodeIds: [],
    });
  });

  it("seeds idle, failed, missing-status, empty-output and missing-output runnable models", () => {
    const nodes = [model("idle", { status: "idle" }), model("failed", { status: "failed" }),
      model("unknown", { status: undefined }), model("empty", { outputUrl: "   " }), model("missing", { outputUrl: undefined })];
    assert.deepEqual(planAffectedRun(nodes, []), {
      nodeIds: ["idle", "failed", "unknown", "empty", "missing"],
      rerunNodeIds: ["idle", "failed", "unknown"], blockedNodeIds: [],
    });
  });

  it("does not seed queued or running nodes even with stale previews", () => {
    assert.deepEqual(planAffectedRun([
      model("queued", { status: "queued", staleOutputUrl: "https://blob/queued" }),
      model("running", { status: "running" }), model("child"),
    ], [edge("queued", "child")]), empty);
  });

  it("excludes all planner and Scro director cards as compute seeds", () => {
    const nodes = [model("explainer", { modelId: "scro:explainer", status: "idle", toolParams: { plannerMode: true } }),
      model("talking", { modelId: "scro:talking-head", status: "failed", toolParams: { plannerMode: true } }),
      model("swap", { modelId: "scro:swap", status: "idle", toolParams: { directorMode: true } }),
      model("teleport", { modelId: "scro:teleport", status: "idle", toolParams: { directorMode: true } })];
    assert.deepEqual(planAffectedRun(nodes, []), empty);
  });

  it("propagates affected outputs through prompt and settings nodes in wave order", () => {
    const nodes = [model("last"), passive("settings", "settings"), model("first", { staleOutputUrl: "https://blob/first" }),
      passive("prompt"), model("middle")];
    assert.deepEqual(planAffectedRun(nodes, [edge("first", "prompt"), edge("prompt", "middle"), edge("middle", "settings"), edge("settings", "last")]), {
      nodeIds: ["first", "middle", "last"], rerunNodeIds: ["first", "middle", "last"], blockedNodeIds: [],
    });
  });

  it("finds missing ancestors through passive nodes and refreshes their other descendants", () => {
    const nodes = [model("target", { status: "failed", outputUrl: undefined }), passive("prompt"),
      model("missing", { outputUrl: undefined }), model("sibling"), model("healthy"), model("unrelated")];
    assert.deepEqual(planAffectedRun(nodes, [edge("missing", "prompt"), edge("prompt", "target"), edge("missing", "sibling"), edge("healthy", "target")]), {
      nodeIds: ["missing", "sibling", "target"], rerunNodeIds: ["sibling"], blockedNodeIds: [],
    });
  });

  it("propagates stale non-compute outputs without scheduling passive or character nodes", () => {
    const nodes = [passive("character", "character", { outputUrl: "https://blob/ref", staleOutputUrl: "https://blob/ref" }), model("target")];
    assert.deepEqual(planAffectedRun(nodes, [edge("character", "target")]), {
      nodeIds: ["target"], rerunNodeIds: ["target"], blockedNodeIds: [],
    });
  });

  for (const status of ["queued", "running"] as const) {
    it(`blocks a ${status} dependency and affected descendants without duplicating jobs`, () => {
      const nodes = [model("busy", { status }), passive("prompt"), model("target", { status: "failed", outputUrl: undefined }),
        model("last"), model("independent", { status: "idle", outputUrl: undefined })];
      assert.deepEqual(planAffectedRun(nodes, [edge("busy", "prompt"), edge("prompt", "target"), edge("target", "last")]), {
        nodeIds: ["independent"], rerunNodeIds: [], blockedNodeIds: ["busy", "target", "last"],
      });
    });
  }

  it("blocks busy descendants reached by an affected seed and retains runnable upstream work", () => {
    assert.deepEqual(planAffectedRun([
      model("seed", { staleOutputUrl: "https://blob/seed" }), model("busy", { status: "running" }), model("last"),
    ], [edge("seed", "busy"), edge("busy", "last")]), {
      nodeIds: ["seed"], rerunNodeIds: ["seed"], blockedNodeIds: ["busy", "last"],
    });
  });

  it("reports blocked descendants when director settings require replan without stale stamps", () => {
    assert.deepEqual(planAffectedRun([director(true), model("frame")], [edge("director", "frame")]), {
      nodeIds: [], rerunNodeIds: [], blockedNodeIds: ["director", "frame"],
    });
  });

  it("blocks completed descendants when only the wired director prompt changed", () => {
    const nodes = [passive("topic", "prompt", { text: "Changed wired topic" }), director(false),
      passive("settings", "settings"), model("frame"), model("video"), model("unrelated")];
    const edges = [{ ...edge("topic", "director"), targetHandle: "prompt" },
      edge("director", "settings"), edge("settings", "frame"), edge("frame", "video")];
    const snapshot = structuredClone({ nodes, edges });
    assert.deepEqual(planAffectedRun(nodes, edges), {
      nodeIds: [], rerunNodeIds: [], blockedNodeIds: ["director", "frame", "video"],
    });
    assert.deepEqual({ nodes, edges }, snapshot);
  });

  it("blocks an incomplete descendant using the effective wired director prompt", () => {
    const nodes = [passive("topic", "prompt", { text: "Changed" }), director(false), model("frame", { outputUrl: undefined })];
    assert.deepEqual(planAffectedRun(nodes, [{ ...edge("topic", "director"), targetHandle: "prompt" }, edge("director", "frame")]), {
      nodeIds: [], rerunNodeIds: [], blockedNodeIds: ["director", "frame"],
    });
  });

  it("respects promptEdited when a changed wire should no longer replace the saved topic", () => {
    const planned = director(false);
    planned.data.toolParams = { ...planned.data.toolParams, promptEdited: true };
    const nodes = [passive("topic", "prompt", { text: "Changed" }), planned, model("frame", { outputUrl: undefined })];
    assert.deepEqual(planAffectedRun(nodes, [{ ...edge("topic", "director"), targetHandle: "prompt" }, edge("director", "frame")]), {
      nodeIds: ["frame"], rerunNodeIds: [], blockedNodeIds: [],
    });
  });

  it("reuses a plan when the effective wire matches plannedWith despite a different saved prompt", () => {
    assert.deepEqual(planAffectedRun([
      passive("topic", "prompt", { text: "Original" }), director(true), model("frame"),
    ], [{ ...edge("topic", "director"), targetHandle: "prompt" }, edge("director", "frame")]), empty);
  });

  it("blocks necessary directors requiring replan through passive ancestors", () => {
    const nodes = [director(true), passive("prompt"), model("frame", { staleOutputUrl: "https://blob/frame" }), model("video")];
    const edges = [edge("director", "prompt"), edge("prompt", "frame"), edge("frame", "video")];
    assert.deepEqual(planAffectedRun(nodes, edges), {
      nodeIds: [], rerunNodeIds: [], blockedNodeIds: ["director", "frame", "video"],
    });
  });

  it("uses an unchanged director plan without scheduling the director", () => {
    assert.deepEqual(planAffectedRun([director(false), model("frame", { outputUrl: undefined })], [edge("director", "frame")]), {
      nodeIds: ["frame"], rerunNodeIds: [], blockedNodeIds: [],
    });
  });

  it("reuses healthy ancestors as dependency boundaries", () => {
    const nodes = [model("busy", { status: "running" }), model("cached"), model("target", { outputUrl: undefined })];
    assert.deepEqual(planAffectedRun(nodes, [edge("busy", "cached"), edge("cached", "target")]), {
      nodeIds: ["target"], rerunNodeIds: [], blockedNodeIds: [],
    });
  });

  it("deduplicates edges, ignores dangling endpoints and preserves node order within waves", () => {
    const nodes = [model("last"), model("b", { outputUrl: undefined }), model("a", { outputUrl: undefined })];
    const edges = [edge("a", "last"), edge("b", "last"), edge("a", "last"), edge("absent", "a"), edge("last", "absent")];
    const expected = { nodeIds: ["b", "a", "last"], rerunNodeIds: ["last"], blockedNodeIds: [] };
    assert.deepEqual(planAffectedRun(nodes, edges), expected);
    assert.deepEqual(planAffectedRun(nodes, [...edges].reverse()), expected);
  });

  it("rejects cycles anywhere in the graph, including completed branches and passive paths", () => {
    const message = /Cannot compute execution waves: cycle detected in canvas graph/;
    assert.throws(() => planAffectedRun([model("a"), model("b")], [edge("a", "b"), edge("b", "a")]), message);
    assert.throws(() => planAffectedRun([model("a"), passive("p")], [edge("a", "p"), edge("p", "a")]), message);
    assert.throws(() => planAffectedRun([passive("p")], [edge("p", "p")]), message);
  });

  it("does not mutate graph snapshots or change results across repeated calls", () => {
    const nodes = [model("seed", { staleOutputUrl: "https://blob/seed" }), model("last")];
    const edges = [edge("seed", "last")];
    const snapshot = structuredClone({ nodes, edges });
    for (const node of nodes) { Object.freeze(node.data); Object.freeze(node); }
    edges.forEach(Object.freeze);
    Object.freeze(nodes); Object.freeze(edges);
    const expected = { nodeIds: ["seed", "last"], rerunNodeIds: ["seed", "last"], blockedNodeIds: [] };
    assert.deepEqual(planAffectedRun(nodes, edges), expected);
    assert.deepEqual(planAffectedRun(nodes, edges), expected);
    assert.deepEqual({ nodes, edges }, snapshot);
  });
});
