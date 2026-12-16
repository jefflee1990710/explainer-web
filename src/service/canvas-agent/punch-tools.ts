import { z } from "zod";
import { expectedNodeMedia } from "@/service/canvas/core/edit-media";
import { insertEdit, type EditToolHandlers } from "./edit-tools";
import { CANVAS_AGENT_MAX_ADDED_NODES, type CanvasAgentToolResult, type CanvasAgentWorkingGraph } from "./working-graph";

const MAX_TIME_SEC = 36000;
const MIN_GAP_SEC = 0.5;
const punchSchema = z.object({
  atSec: z.number().min(0).max(MAX_TIME_SEC).describe("Start of the punch in seconds on this source output."),
  durationSec: z.number().min(0.3).max(3).optional().describe("Includes the return to normal. Default 1 second."),
  zoomPct: z.number().min(101).max(200).optional().describe("Peak zoom percentage. Default 120."),
  xPct: z.number().min(0).max(100).optional().describe("Anchor from left, default 50%."),
  yPct: z.number().min(0).max(100).optional().describe("Anchor from top, default 50%."),
});

export const PUNCH_TOOL_SCHEMAS = {
  auto_punch: z.object({
    sourceId: z.string().min(1),
    sourcePort: z.string().min(1).optional().describe("Default output. Use video-b for Split part B."),
    punches: z.array(punchSchema).min(1).max(8),
  }),
};

type PunchInput = z.infer<typeof PUNCH_TOOL_SCHEMAS.auto_punch>;

function autoPunch(g: CanvasAgentWorkingGraph, h: EditToolHandlers, input: PunchInput): CanvasAgentToolResult {
  const parsed = PUNCH_TOOL_SCHEMAS.auto_punch.safeParse(input);
  if (!parsed.success) return { error: parsed.error.message };
  const { sourceId, sourcePort, punches } = parsed.data;
  const remaining = CANVAS_AGENT_MAX_ADDED_NODES - g.addedNodes;
  if (punches.length > remaining) return { error: `Each punch needs one node. Only ${remaining} nodes remain this turn.` };

  const duration = expectedNodeMedia(g, sourceId, new Set(), sourcePort)?.durationSec;
  const limit = Math.min(duration ?? MAX_TIME_SEC, MAX_TIME_SEC);
  let earliest = 0;
  const edits = [];
  for (const p of punches.sort((a, b) => a.atSec - b.atSec)) {
    // Avoid binary rounding errors at exact spacing and clip boundaries.
    const end = Number((p.atSec + (p.durationSec ?? 1)).toFixed(9));
    if (p.atSec < earliest) return { error: `Leave at least ${MIN_GAP_SEC}s after the previous punch ends. Start at ${earliest}s or later.` };
    if (end > limit) return { error: `Punch ends at ${end}s, beyond the ${limit}s limit for this output.` };
    earliest = Number((end + MIN_GAP_SEC).toFixed(9));
    edits.push({
      ffmpegMotionPreset: "punch", ffmpegStartSec: p.atSec, ffmpegEndSec: end,
      ffmpegZoomPct: p.zoomPct ?? 120, ffmpegXPct: p.xPct ?? 50, ffmpegYPct: p.yPct ?? 50,
    });
  }

  // insertEdit can report a partial rewire after adding a node. Publish only a complete chain.
  const draft = { ...g, ...structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups }), ops: [...g.ops] };
  const nodeIds: string[] = [];
  let nodeId = sourceId;
  for (const toolParams of edits) {
    const result = insertEdit(draft, h, {
      modelId: "ffmpeg:motion", sourceId: nodeId, sourcePort: nodeIds.length ? undefined : sourcePort, toolParams,
    });
    if (result.error || typeof result.nodeId !== "string") {
      return { error: `Punch ${nodeIds.length + 1} failed (${result.error ?? "missing node"}). All punches rolled back. No new nodes exist.` };
    }
    nodeId = result.nodeId;
    nodeIds.push(nodeId);
  }
  Object.assign(g, draft);
  return { ok: true, nodeId, nodeIds };
}

export const PUNCH_TOOL_HANDLERS = { auto_punch: autoPunch };

export const PUNCH_TOOL_DESCRIPTIONS: Record<keyof typeof PUNCH_TOOL_SCHEMAS, string> = {
  auto_punch: "Choose 1–8 meaningful emphasis beats from timed speech, inspected video or user timestamps (key claims, reveals, reactions). Avoid periodic or invented beats. Leave at least 0.5s between the end of one punch and the next start. Insert one editable ffmpeg:motion punch per beat in place. Returns ordered nodeIds and final nodeId. Nothing runs.",
};
