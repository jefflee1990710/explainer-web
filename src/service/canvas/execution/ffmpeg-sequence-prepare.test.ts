import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { prepareSequenceRender } from "./ffmpeg-sequence-prepare";

it("an explicit empty caption override suppresses the resolved upstream prompt", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sequence-caption-override-"));
  try {
    const downloads: string[] = [];
    const args = await prepareSequenceRender(dir, {
      prompt: "1\n00:00:00,000 --> 00:00:02,000\nupstream caption",
      toolParams: { sequence: { captionOverride: "", tracks: { video: [{ id: "v", ref: "v", outSec: 3 }] } } },
      sequenceSources: { v: "mock://local-video" },
    }, "out.mp4", {
      downloadToFile: async (url) => { downloads.push(url); },
      probeStderr: async () => "Duration: 00:00:03.000\nStream #0:0 Video: h264",
    });
    assert.deepEqual(downloads, ["mock://local-video"]);
    assert.deepEqual(await readdir(dir), []);
    assert.ok(!args.join(" ").includes("captions.ass"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
