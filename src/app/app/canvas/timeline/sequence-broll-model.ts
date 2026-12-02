// B-roll uses timed overlays so the underlying edit and all existing sound stay locked.
import { canvasSequenceSchema, SEQUENCE_LIMITS, type CanvasSequence } from "@/model/canvas-sequence";
import { sequenceItemId } from "@/service/canvas/core/sequence";
import type { SequenceSource } from "./use-sequence-sources";

export type BrollCandidateRequest = {
  prompt: string;
  startSec: number;
  endSec: number;
  aspectRatio: CanvasSequence["aspectRatio"];
  paidGenerationAuthorized: boolean;
};
export type BrollGenerationRequest = BrollCandidateRequest & {
  count: 2;
  preserveAudio: true;
  preserveDuration: true;
};
// The workspace adapter reuses its agent replay / generation confirmation flow and wires outputs.
export type BrollGenerationHandler = (request: BrollGenerationRequest) => Promise<void | string[]>;

export async function requestBrollCandidates(request: BrollCandidateRequest, generate: BrollGenerationHandler): Promise<void | string[]> {
  if (!request.paidGenerationAuthorized) throw new Error("請先確認付費生成兩個候選。 / Confirm paid generation of two candidates.");
  if (!request.prompt.trim() || !Number.isFinite(request.startSec) || !Number.isFinite(request.endSec) || request.startSec < 0 || request.endSec <= request.startSec) {
    throw new Error("請輸入描述及有效時間範圍。 / Enter a prompt and valid time range.");
  }
  return generate({ ...request, prompt: request.prompt.trim(), count: 2, preserveAudio: true, preserveDuration: true });
}

export function applyBroll(
  seq: CanvasSequence,
  sources: Record<string, SequenceSource>,
  ref: string,
  startSec: number,
  endSec: number,
  totalSec: number,
  replaceId?: string,
): CanvasSequence {
  const source = sources[ref];
  const existing = replaceId ? seq.tracks.overlay.find((layer) => layer.id === replaceId && layer.id.startsWith("broll-")) : undefined;
  if (replaceId && !existing) throw new Error("B-roll 已移除。 / B-roll has been removed.");
  const start = existing?.startSec ?? startSec;
  const end = existing?.endSec ?? endSec;
  if (!source?.url || source.kind === "audio") throw new Error("請選取可用圖片或影片。 / Choose an available image or video.");
  if (![start, end, totalSec].every(Number.isFinite) || start < 0 || end <= start || end > totalSec) {
    throw new Error("請選取時間線內的有效範圍。 / Choose a valid range within the timeline.");
  }
  if (source.kind === "video" && (source.durationSec === undefined || source.durationSec < end - start)) {
    throw new Error("影片長度不足或仍在讀取。 / Video is too short or its duration is loading.");
  }
  if (!existing && seq.tracks.overlay.length >= SEQUENCE_LIMITS.overlays) throw new Error("已達圖層上限。 / Layer limit reached.");
  const layer = canvasSequenceSchema.shape.tracks.parse({ overlay: [{
    ...existing,
    id: existing?.id ?? sequenceItemId("broll"),
    kind: source.kind,
    ref,
    // Rebinding must follow the chosen wire, never the replaced source.
    src: undefined,
    startSec: start,
    endSec: end,
    x: 0,
    y: 0,
    scalePct: 100,
    opacity: 1,
  }] }).overlay[0]!;
  const overlay = existing ? seq.tracks.overlay.map((item) => item.id === existing.id ? layer : item) : [...seq.tracks.overlay, layer];
  return { ...seq, tracks: { ...seq.tracks, overlay } };
}
