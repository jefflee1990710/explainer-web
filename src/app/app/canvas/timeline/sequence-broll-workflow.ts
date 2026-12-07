// Builds two image nodes and registers their wires before execution, keeping candidates off all tracks.
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import type { CanvasModelSpec } from "@/model/canvas-model";
import { readSequence, syncSequenceWithEdges } from "@/service/canvas/core/sequence";
import type { BrollGenerationRequest } from "./sequence-broll-model";

export function brollImageModel(models: readonly CanvasModelSpec[]) {
  return models.find((model) => model.id === "google:gemini-nano-banana-2.1" && model.output.type === "image" && model.available !== false && model.runtimeStatus !== "unavailable")
    ?? models.find((model) => model.category === "image" && model.output.type === "image" && model.provider === "google" && model.available !== false && model.runtimeStatus !== "unavailable");
}

export async function generateSequenceBroll(input: {
  nodeId: string;
  request: BrollGenerationRequest;
  models: readonly CanvasModelSpec[];
  readGraph: () => { nodes: CanvasNode[]; edges: CanvasEdge[] };
  commit: (graph: { nodes: CanvasNode[]; edges: CanvasEdge[] }) => void;
  runNode: (id: string) => Promise<void>;
  newId: () => string;
}): Promise<string[]> {
  const { request, nodeId } = input;
  if (!request.paidGenerationAuthorized || request.count !== 2 || !request.prompt.trim()) throw new Error("Confirm paid generation of two B-roll images.");
  const model = brollImageModel(input.models);
  if (!model) throw new Error("No image generation model is available.");
  const graph = input.readGraph();
  const target = graph.nodes.find((node) => node.id === nodeId && node.data.modelId === "ffmpeg:sequence");
  if (!target) throw new Error("Sequence no longer exists.");
  const sequence = syncSequenceWithEdges(readSequence(target.data.toolParams), nodeId, graph.edges);
  if (![request.startSec, request.endSec].every(Number.isFinite) || request.startSec < 0 || request.endSec <= request.startSec) throw new Error("Invalid B-roll window.");
  const candidates: CanvasNode[] = [0, 1].map((index) => ({
    id: `model-${input.newId()}`, type: "model",
    position: { x: target.position.x - 380, y: target.position.y + index * 320 },
    data: {
      modelId: model.id,
      presetId: model.defaultPresetId,
      resolution: "1k",
      // Google stills have no 4:5 or 21:9. The overlay crop covers the sequence frame.
      aspectRatio: request.aspectRatio === "4:5" ? "3:4" : request.aspectRatio === "21:9" ? "16:9" : request.aspectRatio,
      label: `B-roll ${index + 1}`,
      status: "idle",
      prompt: `${request.prompt.trim()}\nCreate a full-frame B-roll still image. Variation ${index + 1} of 2. ${index === 0 ? "Use a wide establishing composition." : "Use a distinct close-up detail composition."} No text or captions.`,
    },
  }));
  const wires: CanvasEdge[] = candidates.map((node) => ({ id: `e-${input.newId()}`, source: node.id, sourceHandle: "output", target: nodeId, targetHandle: "refImages" }));
  const nextSequence = { ...sequence, sources: [...(sequence.sources ?? []), ...wires.map((edge) => ({ ref: edge.id, src: `${edge.source}:output` }))] };
  input.commit({
    nodes: [
      ...graph.nodes.map((node) => node.id === nodeId
        ? { ...node, data: { ...node.data, toolParams: { ...node.data.toolParams, sequence: nextSequence } } }
        : node),
      ...candidates,
    ],
    edges: [...graph.edges, ...wires],
  });
  // Sequential submissions reuse the normal run action and its wallet / polling lifecycle.
  for (const candidate of candidates) await input.runNode(candidate.id);
  return wires.map((edge) => edge.id);
}
