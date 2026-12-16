import assert from "node:assert/strict";
import { it } from "node:test";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { cuesToSrt, parseSrt } from "@/service/canvas/core/captions";
import { readSequence } from "@/service/canvas/core/sequence";
import { applyCanvasAgentOps } from "./apply-ops";
import { HIGHLIGHT_TOOL_HANDLERS as tools } from "./highlight-tools";
import { CANVAS_AGENT_TOOL_HANDLERS as h } from "./tools";
import { createWorkingGraph } from "./working-graph";

const ranges = [{ title: "Opening", startSec: 10, endSec: 20 }, { title: "Answer", startSec: 20, endSec: 35 }];
const sourceId = "long:video";
function graph(text = cuesToSrt([{ start: 9, end: 21, text: "edited" }])) {
  const url = "https://example.org/source.mp4";
  return createWorkingGraph({ catalog: STATIC_CANVAS_MODELS, assets: [], nodes: [
    { id: sourceId, type: "media", position: { x: 0, y: 0 }, data: {
      mediaUrl: url, mediaKind: "video", outputMeta: { url, durationSec: 3600 },
    } },
    { id: "cc", type: "model", position: { x: 400, y: 0 }, data: { modelId: "scro:auto-captions", text } },
  ], edges: [{ id: "original", source: sourceId, target: "cc", sourceHandle: "output", targetHandle: "video" }] });
}

it("pages through the original SRT without gaps or mutations", () => {
  const text = cuesToSrt(Array.from({ length: 700 }, (_, i) => ({ start: i, end: i + 1, text: `line ${i}` })));
  const g = graph(text);
  let result = "";
  do {
    const page = tools.read_transcript(g, h, { sourceId, offset: result.length });
    assert.equal(page.captionsNodeId, "cc");
    assert.ok(typeof page.srt === "string" && page.srt.length > 0 && page.srt.length <= 12000);
    result += page.srt;
    if (page.nextOffset === null) break;
    assert.equal(page.nextOffset, result.length);
  } while (result.length <= text.length);
  assert.equal(result, text);
  assert.deepEqual(g.ops, []);
});

it("replays titled, separate portrait sequences with clipped and rebased captions", () => {
  const g = graph();
  const initial = structuredClone({ nodes: g.nodes, edges: g.edges });
  const res = tools.create_highlights(g, h, { sourceId, ranges, captionsNodeId: "cc" });
  assert.equal(res.error, undefined);
  const { nodes, edges } = applyCanvasAgentOps(initial, g.ops).graph;
  assert.deepEqual(nodes.slice(0, 2), initial.nodes);
  assert.deepEqual(edges[0], initial.edges[0]);
  assert.equal(g.addedNodes, 4);
  for (const [index, range] of ranges.entries()) {
    const node = nodes.find(n => n.data.label === range.title)!;
    const seq = readSequence(node.data.toolParams);
    assert.equal(seq.aspectRatio, "9:16");
    assert.equal(seq.tracks.video.length, 1);
    const clip = seq.tracks.video[0]!;
    assert.equal(clip.inSec, range.startSec);
    assert.equal(clip.outSec, range.endSec);
    assert.equal(edges.find(e => e.id === clip.ref)?.source, sourceId);
    const prompt = edges.find(e => e.target === node.id && e.targetHandle === "prompt")!;
    assert.deepEqual(parseSrt(nodes.find(n => n.id === prompt.source)!.data.text!), [
      { start: 0, end: index ? 1 : 10, text: "edited" },
    ]);
  }
});

it("rejects invalid ranges, unrelated transcripts and late failures atomically", () => {
  const g = graph();
  const before = () => JSON.stringify(g);
  const snapshot = before();
  for (const patch of [{ startSec: 19 }, { title: " " }, { endSec: 3601 }, { endSec: 20 }, { endSec: Infinity }]) {
    assert.ok(tools.create_highlights(g, h, { sourceId, ranges: [ranges[0]!, { ...ranges[1]!, ...patch }] }).error);
  }
  assert.ok(tools.create_highlights(g, h, { sourceId, ranges, captionsNodeId: "other" }).error);
  let calls = 0;
  assert.ok(tools.create_highlights(g, { ...h, connect: (draft, input) =>
    ++calls === 2 ? { error: "wire failed" } : h.connect(draft, input) }, { sourceId, ranges }).error);
  assert.equal(calls, 2);
  assert.equal(before(), snapshot);
});
