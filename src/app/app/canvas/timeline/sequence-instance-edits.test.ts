import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CanvasEdge } from "@/model/canvas";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { placeClips, readSequence, syncSequenceWithEdges } from "@/service/canvas/core/sequence";
import { buildSequenceFfmpegArgs } from "@/service/canvas/execution/ffmpeg-sequence";
import { appendSequenceSource, removeSequenceItem, splitSequenceClip, stepSequenceFrame } from "./sequence-instance-edits";

const edges: CanvasEdge[] = [{ id: "wire", source: "source", sourceHandle: "output", target: "sequence", targetHandle: "videos" }];
const initial = () => syncSequenceWithEdges(canvasSequenceSchema.parse({ tracks: { video: [{ id: "clip", ref: "wire", inSec: 1, outSec: 9, speed: 2 }] } }), "sequence", edges);
const durations = { wire: 10 };

// Exercise JSON persistence and the same edge synchronization used before execution.
const reload = (seq: ReturnType<typeof initial>, currentEdges = edges) => syncSequenceWithEdges(readSequence({ sequence: JSON.parse(JSON.stringify(seq)) }), "sequence", currentEdges);

describe("sequence source instances", () => {
  it("splits at a frame boundary in source time, retaining both instances on reload and execution", () => {
    const split = splitSequenceClip(initial(), "clip", 2, durations);
    assert.deepEqual(split.tracks.video.map((clip) => [clip.ref, clip.inSec, clip.outSec, clip.speed]), [["wire", 1, 5, 2], ["wire", 5, 9, 2]]);
    const restored = reload(split);
    assert.deepEqual(restored, split);
    assert.deepEqual(placeClips(restored, durations).map((item) => [item.start, item.end]), [[0, 2], [2, 4]]);
    const args = buildSequenceFfmpegArgs(restored, { sources: { wire: { kind: "video", file: "source.mp4", durationSec: 10, hasAudio: true } }, textFiles: {} }, "output.mp4");
    assert.equal(args.filter((arg) => arg === "source.mp4").length, 2);
    assert.ok(args.join(" ").includes("-ss 1 -t 4 -i source.mp4"));
    assert.ok(args.join(" ").includes("-ss 5 -t 4 -i source.mp4"));
  });

  it("keeps all split instances when a wire is recreated", () => {
    const split = splitSequenceClip(initial(), "clip", 2, durations);
    const rebound = reload(split, [{ ...edges[0]!, id: "new-wire" }]);
    assert.deepEqual(rebound.tracks.video.map((clip) => [clip.ref, clip.inSec, clip.outSec]), [["new-wire", 1, 5], ["new-wire", 5, 9]]);
    assert.deepEqual(rebound.sources, [{ ref: "new-wire", src: "source:output" }]);
  });

  it("ripple-deletes instances without resurrecting the final deleted instance", () => {
    const split = splitSequenceClip(initial(), "clip", 2, durations);
    const removed = reload(removeSequenceItem(split, { kind: "clip", id: "clip" }));
    assert.equal(removed.tracks.video.length, 1);
    assert.equal(placeClips(removed, durations)[0]!.start, 0);
    const empty = reload(removeSequenceItem(removed, { kind: "clip", id: removed.tracks.video[0]!.id }));
    assert.equal(empty.tracks.video.length, 0);
    assert.equal(empty.sources?.length, 1);
    const inserted = reload(appendSequenceSource(empty, "wire", "video"));
    const duplicate = reload(appendSequenceSource(inserted, "wire", "video"));
    assert.equal(duplicate.tracks.video.length, 2);
    assert.equal(duplicate.tracks.video[0]!.ref, duplicate.tracks.video[1]!.ref);
    assert.deepEqual(reload(split), split);
  });

  it("preserves audio and overlay instances sharing one wire", () => {
    const seq = canvasSequenceSchema.parse({ tracks: {
      audio: [{ id: "a1", ref: "audio" }, { id: "a2", ref: "audio", inSec: 2 }],
      overlay: [{ id: "l1", kind: "image", ref: "image" }, { id: "l2", kind: "image", ref: "image", startSec: 3 }],
    } });
    const result = syncSequenceWithEdges(seq, "sequence", [
      { ...edges[0]!, id: "audio", targetHandle: "audios" },
      { ...edges[0]!, id: "image", targetHandle: "refImages" },
    ]);
    assert.equal(result.tracks.audio.length, 2);
    assert.equal(result.tracks.overlay.length, 2);
    const removed = removeSequenceItem(result, { kind: "audio", id: "a1" });
    assert.equal(removed.tracks.audio[0]!.id, "a2");
  });

  it("rejects edge splits and steps exactly one frame inside timeline bounds", () => {
    const seq = initial();
    assert.equal(splitSequenceClip(seq, "clip", 0, durations), seq);
    assert.equal(splitSequenceClip(seq, "clip", 4, durations), seq);
    assert.equal(splitSequenceClip(seq, "clip", NaN, durations), seq);
    for (const fps of [24, 30, 60]) {
      assert.equal(stepSequenceFrame(1, 1, fps, 4), (fps + 1) / fps);
      assert.equal(stepSequenceFrame(1, -1, fps, 4), (fps - 1) / fps);
      assert.equal(stepSequenceFrame(0, -1, fps, 4), 0);
      assert.equal(stepSequenceFrame(4, 1, fps, 4), 4);
    }
  });
});
