import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { cuesToSrt, parseSrt } from "@/service/canvas/core/captions";
import { syncSequenceWithEdges } from "@/service/canvas/core/sequence";
import { deleteTranscriptCue, editTranscriptCue, transcriptCues } from "./sequence-transcript-model";

const cues = [{ start: 1, end: 2, text: "remove" }, { start: 3, end: 4, text: "keep" }];
const base = () => canvasSequenceSchema.parse({ tracks: {
  video: [{ id: "v", ref: "v", src: "source:output", inSec: 2, outSec: 12, speed: 2 }],
  overlay: [{ id: "o", kind: "text", text: "label", startSec: 1.5, endSec: 4 }],
  audio: [{ id: "a", ref: "a", inSec: 3, outSec: 8 }],
} });

describe("sequence transcript", () => {
  it("honors an empty override and preserves timestamps when editing text", () => {
    const seq = base();
    const edited = editTranscriptCue(seq, cues, 1, "changed");
    assert.deepEqual(parseSrt(edited.captionOverride!), [cues[0], { ...cues[1], text: "changed" }]);
    assert.deepEqual(transcriptCues({ ...seq, captionOverride: "" }, cuesToSrt(cues)), []);
    assert.equal(editTranscriptCue(seq, cues, 1, " "), seq);
  });

  it("splits sped-up video and audio in source seconds and ripples overlays/subtitles", () => {
    const result = deleteTranscriptCue(base(), {}, cues, 0, (prefix) => `${prefix}-split`);
    assert.ok("seq" in result);
    assert.deepEqual(result.seq.tracks.video.map((clip) => [clip.inSec, clip.outSec]), [[2, 4], [6, 12]]);
    assert.deepEqual(result.seq.tracks.audio.map((item) => [item.startSec, item.inSec, item.outSec]), [[0, 3, 4], [1, 5, 8]]);
    assert.deepEqual([result.seq.tracks.overlay[0]!.startSec, result.seq.tracks.overlay[0]!.endSec], [1, 3]);
    assert.deepEqual(parseSrt(result.seq.captionOverride!), [{ start: 2, end: 3, text: "keep" }]);
  });

  it("does not resurrect a fully removed source after wire sync or source rebinding", () => {
    const seq = canvasSequenceSchema.parse({ tracks: { video: [
      { id: "v1", ref: "e1", src: "s1:output", outSec: 2 },
      { id: "v2", ref: "e2", src: "s2:output", outSec: 2 },
    ] } });
    const result = deleteTranscriptCue(seq, {}, [{ start: 0, end: 2, text: "cut" }], 0);
    assert.ok("seq" in result);
    assert.ok(result.seq.excludedVideoRefs?.includes("e1"));
    const stored = canvasSequenceSchema.parse(result.seq);
    const synced = syncSequenceWithEdges(stored, "n", [
      { id: "new-e1", source: "s1", target: "n", sourceHandle: "output", targetHandle: "videos" },
      { id: "e2", source: "s2", target: "n", sourceHandle: "output", targetHandle: "videos" },
    ]);
    assert.deepEqual(synced.tracks.video.map((clip) => clip.ref), ["e2"]);
  });

  it("guards overlapping transitions, captions, unknown lengths and deleting all video", () => {
    const seq = base();
    assert.deepEqual(deleteTranscriptCue(seq, {}, [{ start: 0, end: 5, text: "all" }], 0), { error: "last-video" });
    assert.deepEqual(deleteTranscriptCue(seq, {}, [cues[0]!, { start: 1.5, end: 3, text: "overlap" }], 0), { error: "captions" });
    const unknown = canvasSequenceSchema.parse({ tracks: { video: [{ id: "u", ref: "u" }] } });
    assert.deepEqual(deleteTranscriptCue(unknown, {}, cues, 0), { error: "timing" });
    const transition = canvasSequenceSchema.parse({ tracks: { video: [{ id: "1", ref: "1", outSec: 3 }, { id: "2", ref: "2", outSec: 3, transitionIn: { effect: "fade", durationSec: 0.5 } }] } });
    assert.deepEqual(deleteTranscriptCue(transition, {}, cues, 0), { error: "transition" });
  });

  it("guards video overlays and loop/fade audio while preserving the input", () => {
    const seq = base();
    seq.tracks.overlay[0]!.kind = "video";
    assert.deepEqual(deleteTranscriptCue(seq, {}, cues, 0), { error: "video-overlay" });
    const audio = base();
    audio.tracks.audio[0]!.loop = true;
    const before = structuredClone(audio);
    assert.deepEqual(deleteTranscriptCue(audio, { a: 10 }, cues, 0), { error: "audio" });
    assert.deepEqual(audio, before);
    audio.tracks.audio[0]!.loop = false;
    audio.tracks.audio[0]!.fadeInSec = 1;
    assert.deepEqual(deleteTranscriptCue(audio, {}, cues, 0), { error: "audio" });
  });
});
