import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { canvasCharacterIds } from "@/service/canvas-agent/canvas-characters";
import { CANVAS_AGENT_TOOL_HANDLERS as T } from "@/service/canvas-agent/tools";
import { createWorkingGraph } from "@/service/canvas-agent/working-graph";

const JIM = "6afaa18cbdd00015c634043e";
const BLOB = "https://9he1njomuxtmv8tb.public.blob.vercel-storage.com/explainer/characters";
const JIM_PHOTO = `${BLOB}/${JIM}/6afaa18cbdd00015c634043d-standing`;
const JIM_LOCK = `${BLOB}/${JIM}/6b02731111f71d4525049483`;

function model(id: string, modelId: string, extra: Partial<CanvasNode["data"]> = {}): CanvasNode {
  return { id, type: "model", position: { x: 900, y: 2000 }, data: { modelId, status: "idle", ...extra } };
}

// The canvas from the bug report: Jim's photo plus a half-deleted expanded Explainer.
function canvas(extraNodes: CanvasNode[] = []) {
  const nodes: CanvasNode[] = [
    { id: "media-5c839307", type: "media", position: { x: 542, y: 1199 }, data: { label: "Jim", mediaKind: "image", mediaUrl: JIM_PHOTO } },
    { id: "exp-020dc4-ref-1", type: "media", position: { x: 538, y: 1524 }, data: { label: "參考圖 1", mediaKind: "image", mediaUrl: JIM_LOCK } },
    model("exp-020dc4-frame-1", "google:gemini-nano-banana-2.1", { aspectRatio: "9:16" }),
    model("exp-020dc4-video-1", "minimax:MiniMax-H3", { aspectRatio: "9:16" }),
    ...extraNodes,
  ];
  const edges: CanvasEdge[] = [
    { id: "a", source: "exp-020dc4-ref-1", sourceHandle: "output", target: "exp-020dc4-frame-1", targetHandle: "refImages" },
    { id: "b", source: "exp-020dc4-frame-1", sourceHandle: "output", target: "exp-020dc4-video-1", targetHandle: "startImage" },
  ];
  let n = 0;
  return createWorkingGraph({
    nodes,
    edges,
    catalog: STATIC_CANVAS_MODELS,
    assets: [],
    characters: [
      { id: JIM, name: "Jim", previewUrl: JIM_PHOTO },
      { id: "6afaa18cbdd00015c6340000", name: "Cathy" },
    ],
    nextId: () => `id${++n}`,
  });
}

describe("replace_group", () => {
  it("rejects implicit, group and node targets without rebuilding or replanning", () => {
    const g = canvas([model('th-dir', 'scro:talking-head', {
      prompt: 'Old script', toolParams: { plannerMode: true, characterId: JIM, planStatus: 'planned' },
    })]);
    const before = structuredClone([g.nodes, g.edges, g.groups]);
    for (const target of [{}, { groupId: 'exp-020dc4' }, { nodeId: 'exp-020dc4-video-1' }, { nodeId: 'th-dir' }]) {
      assert.match(String(T.replace_group(g, { ...target, prompt: 'new' }).error), /director/i);
      assert.deepEqual([g.nodes, g.edges, g.groups], before);
      assert.deepEqual(g.ops, []);
    }
  });
});

describe("group management tools", () => {
  it("get_canvas lists the inferred Explainer group and each member's groupId", () => {
    const g = canvas();
    const res = T.get_canvas(g) as {
      groups: Array<{ id: string; kind: string; memberIds: string[] }>;
      nodes: Array<{ id: string; groupId?: string }>;
    };
    assert.deepEqual(res.groups.map((gr) => [gr.id, gr.kind, gr.memberIds.length]), [["exp-020dc4", "explainer", 3]]);
    assert.equal(res.nodes.find((n) => n.id === "exp-020dc4-video-1")?.groupId, "exp-020dc4");
    assert.equal(res.nodes.find((n) => n.id === "media-5c839307")?.groupId, undefined);
  });

  it("group_nodes moves members out of their old group; update_group and ungroup edit only the frame", () => {
    const g = canvas();
    const res = T.group_nodes(g, { nodeIds: ["media-5c839307", "exp-020dc4-ref-1"], title: "Refs" }) as { groupId: string };
    assert.deepEqual(g.groups.find((gr) => gr.id === "exp-020dc4")?.memberIds, ["exp-020dc4-frame-1", "exp-020dc4-video-1"]);
    T.update_group(g, { groupId: res.groupId, color: "rose", collapsed: true });
    assert.equal(g.groups.find((gr) => gr.id === res.groupId)?.color, "rose");
    T.ungroup(g, { groupId: res.groupId });
    assert.equal(g.groups.some((gr) => gr.id === res.groupId), false);
    assert.equal(g.nodes.length, 4);
    assert.deepEqual(g.ops.map((o) => o.kind), ["add_group", "update_group", "remove_group"]);
  });

  it("update_group_nodes edits matching members atomically", () => {
    const g = canvas();
    const res = T.update_group_nodes(g, { groupId: "exp-020dc4", role: "video", durationSeconds: 6 }) as { error?: string };
    assert.equal(res.error, undefined);
    assert.equal(g.nodes.find((n) => n.id === "exp-020dc4-video-1")?.data.durationSeconds, 6);
    assert.equal(g.nodes.find((n) => n.id === "exp-020dc4-frame-1")?.data.durationSeconds, undefined);
    assert.match(String(T.update_group_nodes(g, { groupId: "exp-020dc4", role: "voice", prompt: "x" }).error), /No model node/);
  });

  it("delete_group removes the group and all members, or nothing while one is running", () => {
    const g = canvas();
    g.nodes.find((n) => n.id === "exp-020dc4-video-1")!.data.status = "running";
    assert.match(String(T.delete_group(g, { groupId: "exp-020dc4" }).error), /generating|running/);
    assert.equal(g.nodes.length, 4);
    g.nodes.find((n) => n.id === "exp-020dc4-video-1")!.data.status = "idle";
    const res = T.delete_group(g, { groupId: "exp-020dc4" }) as { removedCount: number };
    assert.equal(res.removedCount, 3);
    assert.deepEqual(g.nodes.map((n) => n.id), ["media-5c839307"]);
    assert.deepEqual(g.groups, []);
  });
});

describe("reusing the canvas character", () => {
  it("finds Jim from his photo and his lock image", () => {
    const g = canvas();
    assert.deepEqual(canvasCharacterIds(g, g.nodes), [JIM]);
  });

  it("does not allow implicit or explicit characters to bypass the Director policy", () => {
    const g = canvas();
    for (const toolParams of [undefined, { characterId: JIM }]) {
      assert.ok(T.add_model_node(g, { modelId: 'scro:explainer', prompt: 'What is an LLM', toolParams }).error);
    }
    assert.deepEqual(g.ops, []);
  });
});
