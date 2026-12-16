import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { prepareSequenceRender } from "./ffmpeg-sequence-prepare";

it('Sequence ASS uses wired word timings, estimates edits and preserves static captions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sequence-dynamic-'));
  try {
    const render = async (mode?: string, captionOverride?: string) => {
      await prepareSequenceRender(dir, {
        prompt: '1\n00:00:00,000 --> 00:00:01,000\n你好',
        captionTimings: [{ start: 0, end: 1, text: '你好', words: [
          { from: 0, to: 1, start: 0, end: 0.2 }, { from: 1, to: 2, start: 0.8, end: 1 },
        ] }],
        toolParams: { sequence: { captionOverride, tracks: { video: [{ id: 'v', ref: 'v', outSec: 1 }],
          captions: { mode, activeColor: '#123456' } } } },
        sequenceSources: { v: 'mock://video' },
      }, 'out.mp4', { downloadToFile: async () => {}, probeStderr: async () => 'Duration: 00:00:01.000\nStream #0:0 Video: h264' });
      return readFile(join(dir, 'captions.ass'), 'utf8');
    };
    assert.match(await render('karaoke'), /\\kf20\}你\{\\k60\}\{\\kf20\}好/);
    assert.match(await render('active-word'), /0:00:00\.80,0:00:01\.00,.*你\{\\1c&H563412&\}好/);
    assert.match(await render('karaoke', '早安'), /\\kf50\}早/);
    assert.doesNotMatch(await render(), /\\kf|563412/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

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
