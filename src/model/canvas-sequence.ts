// Timeline document stored on an `ffmpeg:sequence` node as toolParams.sequence. The DAG stays
// the source of truth: every clip, layer, and audio item points at one wired edge (`ref`).

import { z } from "zod";
import { CAPTION_FONT_IDS, SEQUENCE_LOOK_IDS } from "@/model/subtitle-look-id";

export const SEQUENCE_MODEL_ID = "ffmpeg:sequence";
export const SEQUENCE_ASPECTS = ["9:16", "16:9", "1:1", "4:5", "21:9"] as const;
export const SEQUENCE_RESOLUTIONS = ["720p", "1080p", "4k"] as const;
export const SEQUENCE_FPS = [24, 30, 60] as const;
export const SEQUENCE_TRANSITIONS = ["cut", "fade", "dissolve", "wipeleft", "wiperight", "slideleft", "slideright"] as const;
export const SEQUENCE_TEXT_COLORS = ["white", "yellow", "black", "lime", "red"] as const;

export const SEQUENCE_LIMITS = {
  videoClips: 30,
  overlays: 12,
  effects: 12,
  audioItems: 8,
  // Worker render caps (15-minute job timeout).
  maxTotalSec: 600,
  max4kSec: 180,
} as const;

// `src` ("nodeId:handle") rebinds a clip when its edge is recreated with a new id.
const percent = z.number().min(0).max(100);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const regionSchema = z.object({
  tracking:z.array(z.object({at:z.number().min(0).max(600),x:percent,y:percent})).max(120).optional(),
  x: percent, y: percent, w: percent.min(2), h: percent.min(2),
  fx: percent.default(50), fy: percent.default(50), fit: z.enum(['cover','contain']).default('cover'),
}).refine(r => r.x + r.w <= 100.001 && r.y + r.h <= 100.001, 'Region outside canvas');
export type Region = z.infer<typeof regionSchema>;
export const backgroundSchema = z.object({color: hex, gradient: hex.optional(), blur: z.boolean().optional()});
export const layouts = ['auto','reaction','split','pip','side','grid'] as const;
const refFields = { ref: z.string().min(1), src: z.string().optional() };

export const sequenceClipSchema = z.object({
  region: regionSchema.optional(),
  id: z.string().min(1),
  ...refFields,
  inSec: z.number().min(0).default(0),
  // Unset = to the end of the source.
  outSec: z.number().min(0).optional(),
  speed: z.number().min(0.25).max(4).default(1),
  muted: z.boolean().optional(),
  // Clip sound level; unset keeps the source volume.
  gainDb: z.number().min(-40).max(12).optional(),
  transitionIn: z
    .object({ effect: z.enum(SEQUENCE_TRANSITIONS), durationSec: z.number().min(0.1).max(2) })
    .optional(),
});

export const sequenceLayerSchema = z.object({
  region: regionSchema.optional(),
  boxColor: hex.optional(),
  radius: percent.max(50).optional(),
  inSec: z.number().min(0).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  id: z.string().min(1),
  kind: z.enum(["image", "video", "text"]),
  ref: z.string().optional(),
  src: z.string().optional(),
  text: z.string().max(300).optional(),
  startSec: z.number().min(0).default(0),
  // Unset = to the end of the timeline.
  endSec: z.number().min(0).optional(),
  // Image / video layers: top-left corner and width, % of the frame.
  // Overscan allows full-frame pans without exposing the underlying clip.
  x: z.number().min(-50).max(100).default(70),
  y: z.number().min(-50).max(100).default(5),
  scalePct: z.number().min(5).max(150).default(25),
  cover: z.boolean().optional(),
  rotationDeg: z.number().min(-360).max(360).optional(),
  opacity: z.number().min(0).max(1).default(1),
  // Media motion uses local seconds, with the base transform at zero.
  keyframes: z.array(z.object({
    sec: z.number().positive().max(SEQUENCE_LIMITS.maxTotalSec),
    x: z.number().min(-50).max(100), y: z.number().min(-50).max(100),
    scalePct: z.number().min(5).max(150), opacity: z.number().min(0).max(1),
    rotationDeg: z.number().min(-360).max(360).optional(),
    easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out']).optional(),
  })).max(16).refine(points => points.every((p, i) => !i || p.sec > points[i - 1]!.sec)).optional(),
  // Text layers.
  textAnimation: z.enum(['none', 'fade', 'rise']).optional(),
  position: z.enum(["top", "center", "bottom"]).default("bottom"),
  sizePct: z.number().min(2).max(15).default(5),
  color: z.enum(SEQUENCE_TEXT_COLORS).default("white"),
  box: z.boolean().default(false),
});

export const sequenceAudioSchema = z.object({
  id: z.string().min(1),
  ...refFields,
  startSec: z.number().min(0).default(0),
  inSec: z.number().min(0).default(0),
  outSec: z.number().min(0).optional(),
  gainDb: z.number().min(-40).max(12).default(0),
  fadeInSec: z.number().min(0).max(10).default(0),
  fadeOutSec: z.number().min(0).max(10).default(0),
  duck: z.boolean().default(false),
  loop: z.boolean().default(false),
  // Beat grid of the source file (source seconds), from "Snap to beats"; the render ignores it.
  bpm: z.number().min(0).max(400).optional(),
  beats: z.array(z.number().min(0)).max(4000).optional(),
});

// Effects use absolute sequence seconds and frame-relative center coordinates.
export const sequenceEffectSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['motion', 'blur', 'callout', 'spotlight']),
  startSec: z.number().min(0).max(SEQUENCE_LIMITS.maxTotalSec),
  endSec: z.number().positive().max(SEQUENCE_LIMITS.maxTotalSec),
  xPct: z.number().min(0).max(100).optional(),
  yPct: z.number().min(0).max(100).optional(),
  widthPct: z.number().min(1).max(100).optional(),
  heightPct: z.number().min(1).max(100).optional(),
  zoomPct: z.number().min(100).max(200).optional(),
}).refine(e => e.endSec > e.startSec, { path: ['endSec'], message: 'Effect must end after its start' });
export type SequenceEffect = z.infer<typeof sequenceEffectSchema>;

const sequenceEditSchema = z.object({
  speaker: z.object({id:z.string(),cuts:z.array(z.object({start:z.number().min(0).max(600),end:z.number().min(0).max(600)})).max(120)}).optional(),
  primaryAudio: z.string().optional(),
  background: backgroundSchema.optional(),
  effects: z.array(sequenceEffectSchema).max(SEQUENCE_LIMITS.effects)
    .refine(items => new Set(items.map(e => e.id)).size === items.length, 'Duplicate effect ID').optional(),
  captionOverride: z.string().optional(),
  excludedVideoRefs: z.array(z.string()).optional(),
  version: z.literal(1).default(1),
  aspectRatio: z.enum(SEQUENCE_ASPECTS).default("9:16"),
  resolution: z.enum(SEQUENCE_RESOLUTIONS).default("1080p"),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).default(30),
  // Registered wires remain available after their last timeline instance is removed.
  sources: z.array(z.object(refFields)).optional(),
  tracks: z
    .object({
      video: z.array(sequenceClipSchema).max(SEQUENCE_LIMITS.videoClips).default([]),
      overlay: z.array(sequenceLayerSchema).max(SEQUENCE_LIMITS.overlays).default([]),
      audio: z.array(sequenceAudioSchema).max(SEQUENCE_LIMITS.audioItems).default([]),
      captions: z
        .object({
          anchor: z.object({x:percent,y:percent}).optional(),
        look: z.enum(SEQUENCE_LOOK_IDS).default("clean"),
          // Unset follows the look's own typeface.
          font: z.enum(CAPTION_FONT_IDS).optional(),
          mode: z.enum(["static", "active-word", "karaoke"]).optional(),
          activeColor: z.string().regex(/^#[\da-f]{6}$/i).optional(),
          position: z.enum(["bottom", "middle", "top"]).default("bottom"),
        })
        .optional(),
    })
    .default({ video: [], overlay: [], audio: [] }),
});

export const canvasSequenceSchema = sequenceEditSchema.extend({
  versions: z.array(sequenceEditSchema).max(SEQUENCE_ASPECTS.length - 1).optional(),
});

export type CanvasSequence = z.infer<typeof canvasSequenceSchema>;
export type SequenceClip = z.infer<typeof sequenceClipSchema>;
export type SequenceLayer = z.infer<typeof sequenceLayerSchema>;
export type SequenceAudio = z.infer<typeof sequenceAudioSchema>;
export type SequenceTransition = (typeof SEQUENCE_TRANSITIONS)[number];
