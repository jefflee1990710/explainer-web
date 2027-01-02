// Worker side of `ffmpeg:sequence`: downloads each wired source once, probes lengths, writes
// the text / caption ASS files, and returns the single FFmpeg command.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captionTimingsSchema } from "@/model/canvas";
import { cuesFromSubtitleText, cuesToAss } from "@/service/canvas/core/captions";
import { parseMediaProbe } from "@/service/canvas/core/media-meta";
import { readSequence } from "@/service/canvas/core/sequence/document";
import { placeClips, sequenceFrameSize } from "@/service/canvas/core/sequence/timeline";
import { sequenceCaptionStyle, subtitleAlignment } from "@/service/canvas/core/subtitle-look-styles";
import { MISSING_CJK_FONT, prepareCaptionFont, resolveSubtitleFont } from "@/service/canvas/execution/edit-fonts";
import { textOverlayAss } from "@/service/canvas/execution/ffmpeg-edit-more";
import {
  animateSequenceText,
  buildSequenceFfmpegArgs,
  sequenceDurations,
  type SequenceLocalInputs,
  type SequenceLocalSource,
} from "@/service/canvas/execution/ffmpeg-sequence";

export type PrepareSequenceDeps = {
  downloadToFile: (url: string, dest: string) => Promise<void>;
  probeStderr: (dir: string, fileName: string) => Promise<string>;
};

function imageExt(url: string): string {
  const lower = url.toLowerCase();
  return lower.includes(".png") ? "png" : lower.includes(".webp") ? "webp" : "jpg";
}

export async function prepareSequenceRender(
  dir: string,
  snapshot: Record<string, unknown>,
  outputFile: string,
  deps: PrepareSequenceDeps,
): Promise<string[]> {
  const seq = readSequence(snapshot.toolParams as Record<string, unknown> | undefined);
  const urls = (snapshot.sequenceSources ?? {}) as Record<string, string>;

  // Which kind each referenced edge is used as.
  const wanted = new Map<string, SequenceLocalSource["kind"]>();
  for (const clip of seq.tracks.video) wanted.set(clip.ref, "video");
  for (const layer of seq.tracks.overlay) {
    if (layer.ref && layer.kind !== "text") wanted.set(layer.ref, layer.kind);
  }
  for (const item of seq.tracks.audio) wanted.set(item.ref, "audio");

  // One download per distinct URL, even when several items use the same source.
  const byUrl = new Map<string, SequenceLocalSource>();
  const sources: Record<string, SequenceLocalSource> = {};
  let count = 0;
  for (const [ref, kind] of wanted) {
    const url = urls[ref];
    if (!url) continue;
    const key = `${kind}|${url}`;
    let source = byUrl.get(key);
    if (!source) {
      const file = `seq-${count++}.${kind === "image" ? imageExt(url) : kind === "audio" ? "mp3" : "mp4"}`;
      await deps.downloadToFile(url, join(dir, file));
      source = { file, kind };
      if (kind !== "image") {
        const probe = await deps.probeStderr(dir,file).catch(()=> '');
        if (/Video: vp9/i.test(probe) && /alpha_mode\s*:\s*1/i.test(probe)) source.alphaVp9 = true;
        const probed = parseMediaProbe(probe);
        source.durationSec = probed.durationSec;
        source.hasAudio = probed.hasAudio;
      }
      byUrl.set(key, source);
    }
    sources[ref] = source;
  }

  const placed = placeClips(seq, sequenceDurations({ sources, textFiles: {} }));
  const total = placed.length ? placed[placed.length - 1]!.end : 0;
  const { width, height } = sequenceFrameSize(seq);
  const local: SequenceLocalInputs = { sources, textFiles: {} };

  const textLayers = seq.tracks.overlay.filter((layer) => layer.kind === "text" && layer.text?.trim());
  const captions = (seq.captionOverride ?? (typeof snapshot.prompt === "string" ? snapshot.prompt : "")).trim();
  if (textLayers.length || captions) {
    const font = resolveSubtitleFont();
    if (!font) throw new Error(MISSING_CJK_FONT);
    local.fontsDir = font.directory;
    for (const layer of textLayers) {
      const file = `text-${layer.id.replace(/[^a-zA-Z0-9_-]/g, "")}.ass`;
      const ass = textOverlayAss(
        {
          toolParams: {
            ffmpegText: layer.text,
            ffmpegTextStartSec: layer.startSec,
            ...(layer.endSec !== undefined ? { ffmpegTextEndSec: layer.endSec } : {}),
            ffmpegTextColor: layer.color,
            ffmpegTextBox: layer.box,
            ffmpegTextSizePct: layer.sizePct,
            ffmpegTextPosition: layer.position,
          },
        },
        { videoFiles: [], hasAudioByVideo: [], durationsSec: [total], targetWidth: width, targetHeight: height },
      );
      await writeFile(join(dir, file), animateSequenceText(ass, layer, total, width, height), "utf8");
      local.textFiles[layer.id] = file;
    }
    if (captions) {
      const look = seq.tracks.captions;
      let style = sequenceCaptionStyle(look?.look ?? "clean", look?.font);
      const face = await prepareCaptionFont(style.font, dir, font);
      if (face) local.captionFontsDir = face.directory;
      else style = sequenceCaptionStyle(look?.look ?? "clean", "sans");
      const ass = cuesToAss(cuesFromSubtitleText(captions, Math.max(0.5, total)), width, height, face?.family ?? font.family, {
        style,
        fallback: face?.fallback,
        mode: look?.mode,
        color: look?.activeColor,
        timed: captionTimingsSchema.safeParse(snapshot.captionTimings).data,
        alignment: subtitleAlignment(look?.position ?? "bottom"),
      });
      const anchor = look?.anchor;
      await writeFile(join(dir, "captions.ass"), anchor ? ass.replace(/^(Dialogue: (?:[^,\n]*,){9})/gm,
        prefix=>`${prefix}{\\an5\\pos(${Math.round(width*anchor.x/100)},${Math.round(height*anchor.y/100)})}`) : ass, 'utf8');
      local.captionsFile = "captions.ass";
    }
  }

  return buildSequenceFfmpegArgs(seq, local, outputFile);
}
