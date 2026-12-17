import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";
import { probeAudioSeconds } from "@/service/voice/voice-swap";
import { fitQuotedAudio, quotedAudioFilter } from "./quoted-audio";
import { shouldRetrySubmit } from "./task-policy";

test("Avatar IV preserves a fitting take and rejects unknown or excessive lengths before submission", () => {
  assert.equal(quotedAudioFilter(5.01, 6), null);
  for (const seconds of [null, Number.NaN, 0, 9]) {
    assert.throws(() => quotedAudioFilter(seconds, 5), (error: unknown) => !shouldRetrySubmit(error, 1));
  }
});

test("local MP3 padding and tempo fit the quoted second without clipping speech", async () => {
  for (const length of [3, 6]) {
    const audio = execFileSync(ffmpeg!, ["-loglevel", "error", "-f", "lavfi", "-i", `sine=duration=${length}`, "-b:a", "128k", "-f", "mp3", "pipe:1"]);
    const fitted = await fitQuotedAudio(audio, 5);
    assert.equal(Math.ceil((await probeAudioSeconds(fitted, "mp3"))!), 5);
    assert.equal(await fitQuotedAudio(fitted, 5), fitted);
  }
});
