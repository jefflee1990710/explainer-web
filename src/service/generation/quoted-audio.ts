import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runFfmpeg } from "@/service/reel/concat";
import { probeAudioSeconds } from "@/service/voice/voice-swap";
import { PermanentJobError } from "./task-policy";

// Avatar IV ignores duration. Fit the complete take to the quoted billing second.
export function quotedAudioFilter(seconds: number | null, quoted: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    throw new PermanentJobError("無法確認旁白長度，請重新錄音或上傳");
  }
  if (Math.ceil(seconds) === quoted) return null;
  // Leave space for MP3 encoder padding. Never trim speech to meet a quote.
  const target = quoted - 0.12;
  if (seconds < target) return `apad=whole_dur=${target}`;
  const tempo = seconds / target;
  if (tempo > 1.45) {
    throw new PermanentJobError(`旁白長 ${Math.ceil(seconds)} 秒，超過已報價的 ${quoted} 秒，請縮短對白或調整分鏡長度`);
  }
  return `atempo=${tempo.toFixed(6)}`;
}

export async function fitQuotedAudio(audio: Buffer, quoted: number, padShortTake = true): Promise<Buffer> {
  const seconds = await probeAudioSeconds(audio, "mp3");
  // Story sets video duration explicitly and only needs to fit overruns.
  if (!padShortTake && seconds && seconds > 0 && seconds <= quoted) return audio;
  const filter = quotedAudioFilter(seconds, quoted);
  if (!filter) return audio;
  const dir = await mkdtemp(join(tmpdir(), "director-audio-"));
  try {
    await writeFile(join(dir, "in.mp3"), audio);
    await runFfmpeg(dir, ["-y", "-i", "in.mp3", "-af", filter, "-c:a", "libmp3lame", "-ar", "44100", "-b:a", "128k", "out.mp3"]);
    const output = await readFile(join(dir, "out.mp3"));
    if (quotedAudioFilter(await probeAudioSeconds(output, "mp3"), quoted)) {
      throw new PermanentJobError("旁白與報價秒數不符，請調整分鏡長度");
    }
    return output;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
