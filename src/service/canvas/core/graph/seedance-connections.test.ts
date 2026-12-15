import assert from "node:assert/strict";
import test from "node:test";
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { validateEdgeConnection } from "./ports";
import { validateScdlGraph } from "../scdl/validate";

// Pending outputs still need mode validation when the agent constructs the graph.
for (const modelId of ["openrouter:bytedance/seedance-2.0-mini", "openrouter:bytedance/seedance-2.5"]) {
  const catalog = STATIC_CANVAS_MODELS;
  assert.ok(catalog.find(spec => spec.id === modelId)?.inputs.some(port => port.id === "video"));
  const nodes: CanvasNode[] = [
    { id: "clip", type: "model", position: { x: 0, y: 0 }, data: { modelId } },
    ...(["image", "video", "audio"] as const).map(mediaKind => ({
      id: mediaKind, type: "media" as const, position: { x: 0, y: 0 }, data: { mediaKind },
    })),
  ];
  const wire = (handle: string, source = "image"): CanvasEdge => ({ id: handle, source, sourceHandle: "output", target: "clip", targetHandle: handle });
  for (const frame of ["startImage", "endImage"]) {
    for (const [reference, source] of [["refImages", "image"], ["video", "video"], ["refAudio", "audio"]]) {
      test(`${modelId} rejects ${frame} and ${reference} in either connection order`, () => {
        for (const [existing, candidate] of [[wire(frame), wire(reference, source)], [wire(reference, source), wire(frame)]]) {
          const check = validateEdgeConnection(nodes, [existing], candidate, catalog);
          assert.equal(check.valid, false);
          assert.match(check.reason ?? "", /Seedance.*startImage.*refImages/);
          assert.throws(() => validateScdlGraph({ nodes, edges: [existing, candidate], groups: [] }, catalog), /Seedance/);
        }
      });
    }
  }
  test(`${modelId} allows frame pairs and independent reference mode`, () => {
    assert.equal(validateEdgeConnection(nodes, [wire("startImage")], wire("endImage"), catalog).valid, true);
    assert.equal(validateEdgeConnection(nodes, [wire("refImages")], wire("video", "video"), catalog).valid, true);
  });
}
