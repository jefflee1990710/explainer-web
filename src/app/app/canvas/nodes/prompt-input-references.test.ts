import assert from "node:assert/strict";
import test from "node:test";
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { promptInputReferences } from "./prompt-input-references";

test("reference tags follow incoming wire order and exclude prompt/settings", () => {
  const nodes: CanvasNode[] = ["image", "video", "audio"].map((kind) => ({
    id: kind, type: "media", position: { x: 0, y: 0 }, data: { mediaKind: kind as "image" | "video" | "audio" },
  }));
  const wire = (id: string, source: string, targetHandle: string, target = "target"): CanvasEdge => ({ id, source, target, sourceHandle: "output", targetHandle });
  const edges = [wire("1", "image", "refImages"), wire("2", "image", "refImages"), wire("3", "video", "video"), wire("4", "audio", "refAudio"), wire("5", "image", "startImage"), wire("6", "image", "endImage"), wire("7", "image", "prompt"), wire("8", "image", "settings"), wire("9", "image", "image", "other"), wire("10", "missing", "image")];
  assert.deepEqual(promptInputReferences("target", nodes, edges).map((ref) => ref.text), ["Input image 1", "Input image 2", "Input video 1", "Input audio 1", "Start image", "End image"]);
  assert.deepEqual(promptInputReferences("empty", nodes, edges), []);
});
