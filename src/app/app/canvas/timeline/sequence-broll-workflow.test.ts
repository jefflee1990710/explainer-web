import assert from "node:assert/strict";
import { it } from "node:test";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import type { CanvasNode, CanvasEdge } from "@/model/canvas";
import { GOOGLE_STATIC_MODELS } from "@/service/canvas/catalog/google-models";
import { readSequence, syncSequenceWithEdges } from "@/service/canvas/core/sequence";
import { applyBroll, requestBrollCandidates } from "./sequence-broll-model";
import { generateSequenceBroll } from "./sequence-broll-workflow";

it("mock generation registers two selectable images without extending video/audio or duplicating overlays", async () => {
  const sequence = canvasSequenceSchema.parse({ tracks: { video: [{ id: "clip", ref: "main", outSec: 12 }], audio: [{ id: "voice", ref: "audio", outSec: 12 }] } });
  let graph: { nodes: CanvasNode[]; edges: CanvasEdge[] } = {
    nodes: [{ id: "seq", type: "model", position: { x: 400, y: 100 }, data: { modelId: "ffmpeg:sequence", toolParams: { sequence } } }],
    edges: [{ id: "main", source: "video", sourceHandle: "output", target: "seq", targetHandle: "videos" }, { id: "audio", source: "voice", sourceHandle: "output", target: "seq", targetHandle: "audios" }],
  };
  let counter = 0;
  const runs: string[] = [];
  const generate = (request: Parameters<typeof generateSequenceBroll>[0]["request"]) => generateSequenceBroll({
    nodeId: "seq", request, models: GOOGLE_STATIC_MODELS,
    readGraph: () => graph, commit: (next) => { graph = next; }, newId: () => String(++counter),
    runNode: async (id) => {
      assert.ok(graph.edges.some((edge) => edge.source === id && edge.targetHandle === "refImages"));
      runs.push(id);
      graph = { ...graph, nodes: graph.nodes.map((node) => node.id === id ? { ...node, data: { ...node.data, status: "completed", outputKind: "image", outputUrl: `https://example.test/${id}.png` } } : node) };
    },
  });
  const request = { prompt: "City", startSec: 2, endSec: 6, aspectRatio: "9:16" as const, paidGenerationAuthorized: false };
  await assert.rejects(() => requestBrollCandidates(request, generate));
  assert.equal(counter, 0);
  const refs = await requestBrollCandidates({ ...request, paidGenerationAuthorized: true }, generate);
  assert.equal(runs.length, 2);
  assert.equal(refs?.length, 2);
  const synced = syncSequenceWithEdges(readSequence(graph.nodes[0]!.data.toolParams), "seq", graph.edges);
  assert.deepEqual(synced.tracks.video, sequence.tracks.video.map((clip) => ({ ...clip, src: "video:output" })));
  assert.deepEqual(synced.tracks.audio, sequence.tracks.audio.map((audio) => ({ ...audio, src: "voice:output" })));
  assert.deepEqual(synced.tracks.overlay, []);
  const sources = Object.fromEntries(refs!.map((ref) => {
    const edge = graph.edges.find((item) => item.id === ref)!;
    const node = graph.nodes.find((item) => item.id === edge.source)!;
    return [ref, { kind: "image" as const, label: node.data.label!, url: node.data.outputUrl! }];
  }));
  const first = applyBroll(synced, sources, refs![0]!, 2, 6, 12);
  const second = applyBroll(first, sources, refs![1]!, 3, 8, 12, first.tracks.overlay[0]!.id);
  assert.equal(second.tracks.overlay.length, 1);
  assert.equal(second.tracks.overlay[0]!.ref, refs![1]);
  assert.deepEqual([second.tracks.overlay[0]!.startSec, second.tracks.overlay[0]!.endSec], [2, 6]);
  const resynced = syncSequenceWithEdges(second, "seq", graph.edges);
  assert.equal(resynced.tracks.overlay.length, 1);
  assert.deepEqual(resynced.tracks.video, synced.tracks.video);
  assert.deepEqual(resynced.tracks.audio, synced.tracks.audio);
});

it("requests 16:9 stills for a 21:9 sequence", async () => {
  const sequence = canvasSequenceSchema.parse({ aspectRatio: "21:9" });
  let graph: { nodes: CanvasNode[]; edges: CanvasEdge[] } = {
    nodes: [{ id: "seq", type: "model", position: { x: 0, y: 0 }, data: { modelId: "ffmpeg:sequence", toolParams: { sequence } } }],
    edges: [],
  };
  let n = 0;
  await generateSequenceBroll({
    nodeId: "seq",
    request: { prompt: "Skyline", startSec: 0, endSec: 2, aspectRatio: "21:9", paidGenerationAuthorized: true, count: 2, preserveAudio: true, preserveDuration: true },
    models: GOOGLE_STATIC_MODELS,
    readGraph: () => graph,
    commit: (next) => { graph = next; },
    newId: () => String(++n),
    runNode: async () => {},
  });
  assert.deepEqual(graph.nodes.filter((node) => node.id !== "seq").map((node) => node.data.aspectRatio), ["16:9", "16:9"]);
});
