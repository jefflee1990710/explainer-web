import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { canvasSequenceSchema, SEQUENCE_ASPECTS, SEQUENCE_LIMITS, SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
import { getNodeOutputPortType } from '@/service/canvas/core/graph';
import { currentMediaMeta, nodeMediaUrl } from '@/service/canvas/core/media-meta';
import { SEQUENCE_PORTS, syncSequenceWithEdges } from '@/service/canvas/core/sequence';
import { BEAT_SAMPLE_RATE, detectBeats } from '@/service/canvas/core/sequence/beats';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { isAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import type { EditToolHandlers } from './edit-tools';
import { describeSequence } from './sequence-describe';
import type { CanvasAgentToolResult, CanvasAgentWorkingGraph } from './working-graph';

const id = z.string().min(1).max(256);
const maxBytes = 32 * 1024 * 1024;
const maxSeconds = 120;
export const BEAT_TOOL_SCHEMAS = {
  beat_sync: z.strictObject({
    musicNodeId: id.describe('Current canvas audio node with a clear pulse.'),
    videoNodeIds: z.array(id).min(2).max(SEQUENCE_LIMITS.videoClips).describe('Distinct ready video nodes in play order.'),
    beatsPerClip: z.number().int().min(1).max(16).optional().describe('Target beats per shot, default 4. Short sources use fewer beats.'),
    aspectRatio: z.enum(SEQUENCE_ASPECTS).optional(),
  }),
};
type Input = z.infer<typeof BEAT_TOOL_SCHEMAS.beat_sync>;

function source(g: CanvasAgentWorkingGraph, nodeId: string, kind: 'audio' | 'video') {
  const node = g.nodes.find(n => n.id === nodeId);
  if (!node || getNodeOutputPortType(node, g.catalog) !== kind || isOutputStale(node.data)) return;
  if (node.type === 'model' && ((node.data.status && node.data.status !== 'completed') ||
    (node.data.outputKind && node.data.outputKind !== kind))) return;
  const url = nodeMediaUrl(node);
  if (!url || !isAllowedCanvasMediaUrl(url)) return;
  const meta = currentMediaMeta(node);
  if (kind === 'audio' && meta?.hasAudio === false) return;
  return { url, duration: meta?.durationSec };
}

// Bound streamed bytes even without Content-Length. FFmpeg only sees a local, seekable file.
async function analyze(url: string) {
  const signal = AbortSignal.timeout(25_000);
  const response = await fetch(url, { signal, redirect: 'error', cache: 'no-store' });
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty audio');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Unavailable');
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maxBytes) throw new Error('Oversized');
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const cwd = await mkdtemp(join(tmpdir(), 'agent-beats-'));
  try {
    await writeFile(join(cwd, 'music'), Buffer.concat(chunks, length), { signal });
    const { stdout } = await promisify(execFile)(resolveFfmpegBinary(), [
      '-nostdin', '-v', 'error', '-threads', '1', '-protocol_whitelist', 'file',
      '-format_whitelist', 'wav,mp3,aac,flac,ogg,mov,matroska,webm', '-i', 'music',
      '-map', '0:a:0', '-vn', '-t', String(maxSeconds), '-ac', '1', '-ar', String(BEAT_SAMPLE_RATE), '-f', 'f32le', 'pipe:1',
    ], { cwd, signal, timeout: 10_000, killSignal: 'SIGKILL', maxBuffer: maxSeconds * BEAT_SAMPLE_RATE * 4, encoding: 'buffer' });
    return detectBeats(new Float32Array(Uint8Array.from(stdout).buffer));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

async function beatSync(g: CanvasAgentWorkingGraph, h: EditToolHandlers, raw: Input): Promise<CanvasAgentToolResult> {
  const parsed = BEAT_TOOL_SCHEMAS.beat_sync.safeParse(raw);
  if (!parsed.success) return { error: 'Pass one music node and 2–30 video node IDs, with 1–16 beats per clip.' };
  const { musicNodeId, videoNodeIds, beatsPerClip = 4, aspectRatio } = parsed.data;
  const music = source(g, musicNodeId, 'audio');
  if (!music) return { error: 'Choose an available current canvas audio node.' };
  if (new Set(videoNodeIds).size !== videoNodeIds.length) return { error: 'Choose distinct video nodes.' };
  const videos = videoNodeIds.map(id => source(g, id, 'video'));
  if (videos.some(v => !v?.duration || !Number.isFinite(v.duration) || v.duration <= 0)) {
    return { error: 'Choose current canvas videos with known durations.' };
  }
  const grid = await analyze(music.url).catch(() => null);
  if (!grid) return { error: 'Cannot decode music. Check audio format, 32 MiB size limit and 25s timeout.' };
  if (!grid.beats.length) return { error: 'No beats detected. Use longer music with a clear pulse.' };
  // A parallel tool may have changed the inputs during download.
  if (source(g, musicNodeId, 'audio')?.url !== music.url || videoNodeIds.some((id, i) => {
    const current = source(g, id, 'video');
    return !current || current.url !== videos[i]!.url || current.duration !== videos[i]!.duration;
  })) return { error: 'Sources changed during analysis. Check the current canvas and retry.' };

  // Reserve at least one beat for each remaining shot, shortening clips before overrunning a source.
  const beats = grid.beats.filter(b => b >= 0.12 && b <= (music.duration ?? maxSeconds));
  const trims: number[] = [];
  let start = 0;
  let cursor = 0;
  for (const [i, video] of videos.entries()) {
    let end = Math.min(cursor + beatsPerClip, beats.length - (videos.length - i - 1));
    while (end > cursor && beats[end - 1]! > start + video!.duration! + 1e-6) end--;
    if (end <= cursor) return { error: `Not enough beats for clip ${i + 1}. Use longer sources or fewer clips.` };
    trims.push(Math.round((beats[end - 1]! - start) * 1000) / 1000);
    start = beats[end - 1]!;
    cursor = end;
  }

  // Connect on a private draft so a rejected edge or invalid timeline cannot leave partial ops.
  const draft = { ...g, ...structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups, ops: g.ops }) };
  const created = h.add_model_node(draft, { modelId: SEQUENCE_MODEL_ID });
  const node = draft.nodes.find(n => n.id === created.nodeId);
  if (created.error || !node) return { error: created.error ?? 'Cannot create Sequence.' };
  for (const sourceId of [...videoNodeIds, musicNodeId]) {
    const targetPort = sourceId === musicNodeId ? SEQUENCE_PORTS.audio : SEQUENCE_PORTS.video;
    const link = h.connect(draft, { sourceId, targetId: node.id, targetPort });
    if (link.error || !link.edgeId) return { error: link.error ?? 'Cannot wire source.' };
  }
  const seq = syncSequenceWithEdges(canvasSequenceSchema.parse({ aspectRatio }), node.id, draft.edges);
  if (seq.tracks.video.length !== trims.length || seq.tracks.audio.length !== 1) return { error: 'Incomplete Sequence wiring.' };
  seq.tracks.video.forEach((clip, i) => Object.assign(clip, { outSec: trims[i], muted: true }));
  Object.assign(seq.tracks.audio[0]!, grid, { outSec: start });
  const result = canvasSequenceSchema.safeParse(seq);
  if (!result.success) return { error: 'Invalid beat timeline.' };
  const toolParams = { ...node.data.toolParams, sequence: result.data };
  node.data = { ...node.data, toolParams };
  draft.ops.push({ kind: 'update_node', nodeId: node.id, patch: { toolParams } });
  const timeline = describeSequence(draft, node.id);
  if (timeline.issues.length) return { error: timeline.issues.join(' | ') };
  Object.assign(g, draft);
  return { ok: true, nodeId: node.id, bpm: grid.bpm, beatCount: grid.beats.length, timeline };
}

export const BEAT_TOOL_HANDLERS = { beat_sync: beatSync };
export const BEAT_TOOL_DESCRIPTIONS: Record<keyof typeof BEAT_TOOL_SCHEMAS, string> = {
  beat_sync: 'Analyze the first 120s of current canvas music (32 MiB max) and create an editable Sequence with muted clips cut to detected beats, music and beat markers. Use 2–30 distinct ready video nodes with known durations. No render or generation.',
};
