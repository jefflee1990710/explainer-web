import { z } from 'zod';
import {
  canvasSequenceSchema, SEQUENCE_ASPECTS, SEQUENCE_LIMITS, sequenceAudioSchema, sequenceLayerSchema,
} from '@/model/canvas-sequence';
import { expectedNodeMedia } from '@/service/canvas/core/edit-media';
import { getNodeOutputPortType } from '@/service/canvas/core/graph';
import { isSequenceNode, SEQUENCE_PORTS, sequenceItemId, syncSequenceWithEdges } from '@/service/canvas/core/sequence';
import type { EditToolHandlers } from './edit-tools';
import { describeSequence } from './sequence-describe';
import { SEQUENCE_TOOL_HANDLERS } from './sequence-tools';
import type { CanvasAgentToolResult, CanvasAgentWorkingGraph } from './working-graph';

const nodeId = z.string().trim().min(1).describe('Existing Sequence or video node to start a new Sequence from.');
const cue = z.object({
  startSec: z.number().min(0).lt(SEQUENCE_LIMITS.maxTotalSec),
  endSec: z.number().positive().max(SEQUENCE_LIMITS.maxTotalSec).describe('Exclusive timeline end in seconds, after startSec.'),
  sourceId: z.string().trim().min(1).optional().describe('Existing media or model node. Supply exactly one of sourceId or prompt.'),
  prompt: z.string().trim().min(1).max(3000).optional().describe('Create an idle generation node instead of using sourceId.'),
});
const sound = cue.extend({ gainDb: z.number().min(-40).max(12).optional().describe('Default -6 dB.') });
const valid = (c: z.infer<typeof cue>) => c.endSec > c.startSec && !!c.sourceId !== !!c.prompt;
const message = 'Set endSec after startSec and provide exactly one of sourceId or prompt.';
export const CUE_TOOL_SCHEMAS = {
  smart_broll: z.object({ nodeId, cues: z.array(cue.refine(valid, message)).min(1).max(SEQUENCE_LIMITS.overlays) }),
  sound_design: z.object({ nodeId, cues: z.array(sound.refine(valid, message)).min(1).max(SEQUENCE_LIMITS.audioItems) }),
};

type Tool = keyof typeof CUE_TOOL_SCHEMAS;
type Input<K extends Tool> = z.infer<(typeof CUE_TOOL_SCHEMAS)[K]>;

function append(g: CanvasAgentWorkingGraph, h: EditToolHandlers, tool: Tool, input: Input<'sound_design'>): CanvasAgentToolResult {
  const audio = tool === 'sound_design';
  const base = g.nodes.find(n => n.id === input.nodeId);
  if (!base || getNodeOutputPortType(base, g.catalog) !== 'video') return { error: 'Choose a Sequence or video node.' };
  let target = base;
  if (!isSequenceNode(base)) {
    const media = expectedNodeMedia(g, base.id);
    const aspectRatio = SEQUENCE_ASPECTS.find(a => a === base.data.aspectRatio)
      ?? (media?.width && media.height ? (media.width === media.height ? '1:1' : media.width > media.height ? '16:9' : '9:16') : undefined);
    const built = SEQUENCE_TOOL_HANDLERS.build_sequence(g, h, { clips: [{ source: base.id }], aspectRatio });
    if (built.error || typeof built.nodeId !== 'string') return { error: built.error ?? 'Cannot create Sequence.' };
    target = g.nodes.find(n => n.id === built.nodeId)!;
  }
  const id = target.id;
  const raw = target.data.toolParams?.sequence;
  const parsed = canvasSequenceSchema.safeParse(raw === undefined ? {} : raw);
  if (!parsed.success) return { error: 'Repair the invalid Sequence before appending cues.' };
  // Snapshot before connecting: otherwise new video wires become main clips automatically.
  const seq = syncSequenceWithEdges(parsed.data, id, g.edges);
  if (!seq.tracks.video.length) return { error: 'The Sequence needs a main video clip.' };
  const free = audio ? SEQUENCE_LIMITS.audioItems - seq.tracks.audio.length : SEQUENCE_LIMITS.overlays - seq.tracks.overlay.length;
  if (input.cues.length > free) return { error: `Only ${free} more ${audio ? 'audio items' : 'layers'} fit.` };
  const { totalSec, issues } = describeSequence(g, id);
  if (issues.length) return { error: issues.join(' | ') };
  const limit = Math.min(typeof totalSec === 'number' ? totalSec : Infinity,
    seq.resolution === '4k' ? SEQUENCE_LIMITS.max4kSec : SEQUENCE_LIMITS.maxTotalSec);
  const pendingNodeIds: string[] = [];
  for (const [i, c] of input.cues.entries()) {
    const fail = (reason: unknown) => ({ error: `Cue ${i + 1}: ${reason}` });
    if (c.endSec > limit) return fail(`Timeline ends at ${limit}s.`);
    const duration = c.endSec - c.startSec;
    let sourceId = c.sourceId;
    if (c.prompt) {
      if (audio && duration > 120) return fail('Seed Audio supports at most 120 seconds.');
      const prompt = audio ? `Sound effect (${+duration.toFixed(3)}s): ${c.prompt}` : c.prompt;
      if (prompt.length > 3000) return fail('Shorten the SFX prompt to fit 3000 characters including timing.');
      const added = h.add_model_node(g, audio ? {
        modelId: 'argolink:seed-audio-1.0', prompt,
      } : {
        modelId: 'openrouter:bytedance-seed/seedream-5-5', prompt,
        aspectRatio: seq.aspectRatio === '4:5' ? '3:4' : seq.aspectRatio,
      });
      if (added.error || typeof added.nodeId !== 'string') return fail(added.error ?? 'Cannot create source.');
      sourceId = added.nodeId;
      pendingNodeIds.push(sourceId);
    }
    const source = g.nodes.find(n => n.id === sourceId);
    const kind = source && getNodeOutputPortType(source, g.catalog);
    if (!source || (kind !== 'audio' && kind !== 'image' && kind !== 'video') || audio !== (kind === 'audio')) {
      return fail(`Expected ${audio ? 'audio' : 'image or video'} source.`);
    }
    const port = SEQUENCE_PORTS[kind];
    let ref = g.edges.find(e => e.source === source.id && (e.sourceHandle || 'output') === 'output'
      && e.target === id && e.targetHandle === port)?.id;
    if (!ref) {
      const linked = h.connect(g, { sourceId: source.id, targetId: id, targetPort: port });
      if (linked.error || typeof linked.edgeId !== 'string') return fail(linked.error ?? 'Cannot wire source.');
      ref = linked.edgeId;
    }
    const item = { id: sequenceItemId(kind), ref, startSec: c.startSec };
    if (kind === 'audio') {
      seq.tracks.audio.push(sequenceAudioSchema.parse({ ...item, outSec: duration, gainDb: c.gainDb ?? -6 }));
    } else {
      seq.tracks.overlay.push(sequenceLayerSchema.parse({ ...item, kind, endSec: c.endSec, x: 0, y: 0, scalePct: 100, cover: true }));
    }
  }
  // Use the existing writer without replacing tracks (which would lose IDs and keyframes).
  const node = g.nodes.find(n => n.id === id)!;
  node.data.toolParams = { ...node.data.toolParams, sequence: seq };
  const result = SEQUENCE_TOOL_HANDLERS.update_sequence(g, h, { nodeId: id });
  return { ...result, pendingNodeIds };
}

function handler<K extends Tool>(tool: K) {
  return (g: CanvasAgentWorkingGraph, h: EditToolHandlers, input: Input<K>): CanvasAgentToolResult => {
    const parsed = CUE_TOOL_SCHEMAS[tool].safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues.map(i => i.message).join(' | ') };
    // Edit helpers may mutate before reporting a wiring error. Commit only a complete batch.
    const draft = { ...g, ...structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups, ops: g.ops }) };
    const result = append(draft, h, tool, parsed.data);
    if (result.error || !result.ok) return { error: result.error ?? 'No cues added.' };
    Object.assign(g, draft);
    return result;
  };
}

export const CUE_TOOL_HANDLERS = { smart_broll: handler('smart_broll'), sound_design: handler('sound_design') };
export const CUE_TOOL_DESCRIPTIONS: Record<Tool, string> = {
  smart_broll: 'Choose timed cutaways from narration or inspected visuals. Append editable full-frame image/video overlays to a Sequence, or create one from video. Each cue uses an existing sourceId or a pending Seedream image prompt. Nothing runs.',
  sound_design: 'Choose sound cues from inspected actions or narration. Append editable audio to a Sequence, or create one from video. Each cue uses an existing audio sourceId or a pending Seed Audio SFX prompt. Nothing runs.',
};
