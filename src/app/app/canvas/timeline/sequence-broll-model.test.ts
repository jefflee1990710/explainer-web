import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { applyBroll, requestBrollCandidates } from "./sequence-broll-model";

const seq = canvasSequenceSchema.parse({ tracks: {
  video: [{ id: "main", ref: "main", outSec: 12 }],
  audio: [{ id: "voice", ref: "voice", startSec: 1 }],
} });
const sources = {
  footage: { kind: "video" as const, label: "Footage", url: "https://example.com/clip.mp4", durationSec: 6 },
  image: { kind: "image" as const, label: "Still", url: "https://example.com/still.jpg" },
};

describe("B-roll edits", () => {
  it("adds a full-frame window while preserving the main edit and sound", () => {
    const next = applyBroll(seq, sources, "footage", 2, 6, 12);
    assert.equal(next.tracks.video, seq.tracks.video);
    assert.equal(next.tracks.audio, seq.tracks.audio);
    assert.deepEqual(next.tracks.overlay.map(({ kind, ref, startSec, endSec, x, y, scalePct, opacity }) =>
      ({ kind, ref, startSec, endSec, x, y, scalePct, opacity })),
    [{ kind: "video", ref: "footage", startSec: 2, endSec: 6, x: 0, y: 0, scalePct: 100, opacity: 1 }]);
    assert.ok(canvasSequenceSchema.safeParse(next).success);
  });

  it("replaces only the selected B-roll and retains its locked window", () => {
    const first = applyBroll(seq, sources, "footage", 2, 6, 12);
    const layer = first.tracks.overlay[0]!;
    const next = applyBroll(first, sources, "image", 4, 8, 12, layer.id);
    assert.equal(next.tracks.overlay.length, 1);
    assert.deepEqual([next.tracks.overlay[0]!.id, next.tracks.overlay[0]!.ref, next.tracks.overlay[0]!.startSec, next.tracks.overlay[0]!.endSec], [layer.id, "image", 2, 6]);
  });

  it("rejects unknown, short, invalid and excessive windows", () => {
    for (const [ref, start, end] of [["missing", 0, 2], ["footage", 0, 7], ["image", -1, 2], ["image", 4, 4], ["image", 0, 13], ["image", NaN, 3]] as const) {
      assert.throws(() => applyBroll(seq, sources, ref, start, end, 12));
    }
  });

  it("rejects full overlay tracks and stale replacement targets", () => {
    const full = canvasSequenceSchema.parse({ tracks: { ...seq.tracks, overlay: Array.from({ length: 12 }, (_, index) => ({ id: `text-${index}`, kind: "text", text: "Caption" })) } });
    assert.throws(() => applyBroll(full, sources, "image", 0, 2, 12), /Layer limit/);
    assert.throws(() => applyBroll(seq, sources, "image", 0, 2, 12, "broll-gone"), /removed/);
  });

  it("requires explicit consent before sending a two-candidate request to the generation adapter", async () => {
    const calls: unknown[] = [];
    const adapter = async (request: unknown) => { calls.push(request); };
    await assert.rejects(() => requestBrollCandidates({ prompt: "City", startSec: 2, endSec: 6, aspectRatio: "9:16", paidGenerationAuthorized: false }, adapter));
    assert.equal(calls.length, 0);
    await requestBrollCandidates({ prompt: "City", startSec: 2, endSec: 6, aspectRatio: "9:16", paidGenerationAuthorized: true }, adapter);
    assert.deepEqual(calls, [{ prompt: "City", startSec: 2, endSec: 6, aspectRatio: "9:16", paidGenerationAuthorized: true, count: 2, preserveAudio: true, preserveDuration: true }]);
  });
});
