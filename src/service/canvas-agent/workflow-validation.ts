import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import type { CanvasNode } from '@/model/canvas';
import { SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { expectedNodeMedia, wiredSourceMedia } from '@/service/canvas/core/edit-media';
import { getNodeOutputPortType, resolveNodeInputs, validateEdgeConnection } from '@/service/canvas/core/graph';
import { directorNeedsReplan, isPlanDirectorNode, readDirectorPlan } from '@/service/canvas/directors/explainer-director';
import { isTalkingHeadDirectorNode } from '@/service/canvas/directors/talking-head-director';
import { talkingHeadSeconds } from '@/service/director/talking-head';
import { describeSequence } from './sequence-describe';
import { talkingHeadTranscriptError } from './talking-head-transcript';
import { agentToolParamKeys, validateToolParamsForModel, type CanvasAgentWorkingGraph } from './working-graph';
import type { WorkflowRequest } from './workflow-tools';

// Traverse inputs in edge order (including ordered concat clips), once per shared dependency.
function upstream(g: CanvasAgentWorkingGraph, final: string) {
  const ids = new Set<string>();
  const visit = (id: string) => {
    if (ids.has(id)) return;
    ids.add(id);
    for (const edge of g.edges) if (edge.target === id) visit(edge.source);
  };
  visit(final);
  return ids;
}

function inspectModel(g: CanvasAgentWorkingGraph, node: CanvasNode, issues: string[], warnings: string[]) {
  const { id, data } = node;
  const spec = findCanvasModel(data.modelId ?? '', g.catalog);
  const issue = (message: string) => issues.push(`${id}: ${message}`);
  if (!spec || spec.available === false) {
    issue('Unknown or unavailable model');
    return;
  }
  for (const message of nodeRestrictionIssues(node, g.edges, spec, g.catalog)) issue(message);
  const incoming = g.edges.filter(e => e.target === id);
  const refs = new Set<string>();
  for (const edge of incoming) {
    const check = validateEdgeConnection(g.nodes, g.edges.filter(e => e !== edge), edge, g.catalog);
    if (!check.valid) issue(`${edge.targetHandle}: ${check.reason}`);
    if (!['refImages', 'startImage', 'image'].includes(edge.targetHandle)) continue;
    const source = g.nodes.find(n => n.id === edge.source);
    const key = source?.data.mediaUrl || source?.data.outputUrl || `${edge.source}:${edge.sourceHandle}`;
    if (refs.has(key)) warnings.push(`${id}: redundant image reference ${edge.source}`);
    refs.add(key);
  }
  const resolved = resolveNodeInputs(id, g.nodes, g.edges, g.catalog);
  if (!resolved.ok) {
    for (const field of resolved.missingRequiredFields) {
      // Pending generators satisfy wiring even before they have a media URL.
      const wired = incoming.some(e => e.targetHandle === field && g.nodes.some(n => n.id === e.source &&
        (field !== 'prompt' || (!data.toolParams?.promptEdited && n.type === 'model'))));
      if (!wired) issue(`Missing required port or setting ${field}`);
    }
  }
  const { aspectRatio, durationSeconds: seconds, toolParams } = data;
  if (data.presetId && spec.presets.length && !spec.presets.includes(data.presetId)) issue('Invalid presetId');
  if (isPlanDirectorNode(node) && toolParams?.planStatus === 'failed') issue('Director planning failed');
  if (aspectRatio && spec.supportsAspectRatio && spec.presets.some(p => /^\d+:\d+$/.test(p)) && !spec.presets.includes(aspectRatio)) {
    issue(`Unsupported aspectRatio ${aspectRatio}`);
  }
  if (seconds !== undefined && (!Number.isFinite(seconds) || seconds <= 0 || seconds < (spec.minDurationSeconds ?? 0) || seconds > (spec.maxDurationSeconds ?? Infinity))) {
    issue(`Invalid durationSeconds ${seconds}`);
  }
  // Persisted cards also contain private provider state. Only inspect agent-editable values.
  const allowed = agentToolParamKeys(g, spec.id) ?? [];
  const params = Object.fromEntries(Object.entries(toolParams ?? {}).filter(([key]) => allowed.includes(key)));
  const error = validateToolParamsForModel(g, spec.id, params);
  if (error) issue(error);
  if (isTalkingHeadDirectorNode(node)) {
    if (!toolParams?.characterId) issue('Talking Head needs characterId');
    if (!data.prompt?.trim()) issue('Missing spoken transcript');
    const error = talkingHeadTranscriptError(data.prompt ?? '');
    if (error) issue(error);
  }
  if (isPlanDirectorNode(node)) {
    if (toolParams?.replanRequested === true) issue('Director replanRequested is set');
    if (directorNeedsReplan(node)) warnings.push(`${id}: director plan differs from card settings`);
    if (!readDirectorPlan(node)) warnings.push(`${id}: director has no plan yet`);
    for (const clip of readDirectorPlan(node)?.clips ?? []) {
      if (clip.spokenLine && talkingHeadSeconds(clip.spokenLine) > clip.durationSeconds + 1) warnings.push(`${id}: narration timing may exceed clip ${clip.clipNumber}`);
    }
  }
  if (spec.id === SEQUENCE_MODEL_ID) for (const message of describeSequence(g, id).issues) issue(message);
  if (spec.id === 'scro:tts' && resolved.inputs.prompt) {
    const speed = Number(toolParams?.ttsSpeed ?? 1);
    const speech = talkingHeadSeconds(resolved.inputs.prompt) / (speed > 0 ? speed : 1);
    for (const edge of g.edges.filter(e => e.source === id && e.targetHandle === 'refAudio')) {
      const video = wiredSourceMedia(g, edge.target, 'video').media?.durationSec;
      if (video && speech > video + 1) warnings.push(`${id}: narration timing (~${Math.ceil(speech)}s) exceeds ${edge.target} video (${video}s)`);
    }
  }
  return resolved.inputs.prompt;
}

export function inspectWorkflow(g: CanvasAgentWorkingGraph, request: WorkflowRequest) {
  const issues: string[] = [];
  const warnings: string[] = [];
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const selected = new Set(request.nodeIds ?? byId.keys());
  const sinks = g.nodes.filter(n => selected.has(n.id) && n.type === 'model' && !g.edges.some(e => e.source === n.id && selected.has(e.target)));
  const needsFinal = request.outputType || request.aspectRatio || request.durationSeconds || request.narration || request.characterId || request.title;
  const finalId = request.finalNodeId ?? (needsFinal && sinks.length === 1 ? sinks[0].id : undefined);
  if (needsFinal && !finalId) issues.push('Specify finalNodeId to check requested output');
  const path = finalId ? upstream(g, finalId) : selected;
  const scope = new Set([...path, ...(request.nodeIds ?? [])]);
  const signatures = new Map<string, string>();
  const speech: string[] = [];
  const plannedSpeech: string[] = [];
  const directors: string[] = [];
  let characterFound = false;
  let titleFound = false;
  let ratio: string | undefined;
  for (const id of scope) {
    const node = byId.get(id);
    if (!node) { issues.push(`Unknown node ${id}`); continue; }
    const onPath = path.has(id);
    if (!onPath) issues.push(`Orphan ${id} does not reach final output ${finalId}`);
    if (!finalId && node.type !== 'model' && !g.edges.some(e => e.source === id)) warnings.push(`Orphan ${id} has no consumer`);
    const { data } = node;
    if (onPath && request.characterId && [data.characterId, data.toolParams?.characterId].includes(request.characterId)) characterFound = true;
    if (node.type !== 'model') continue;
    const prompt = inspectModel(g, node, issues, warnings);
    const wires = g.edges.filter(e => e.target === id).map(e => [e.source, e.sourceHandle, e.targetHandle]);
    const signature = JSON.stringify([data.modelId, prompt, data.negativePrompt, data.presetId, data.aspectRatio, data.resolution, data.durationSeconds, data.seed, data.toolParams, wires]);
    const previous = signatures.get(signature);
    if (previous) warnings.push(`${id}: possibly redundant node matching ${previous}`);
    signatures.set(signature, id);
    if (!onPath) continue;
    if (isPlanDirectorNode(node)) {
      directors.push(id);
      if (request.allowDirector === false) issues.push(`${id}: director not allowed`);
      const plan = readDirectorPlan(node);
      if (plan) plannedSpeech.push(...plan.clips.map(c => c.spokenLine));
      else if (isTalkingHeadDirectorNode(node)) plannedSpeech.push(data.prompt ?? '');
    }
    if (data.modelId === 'scro:tts') speech.push(prompt ?? '');
    if (data.modelId === 'ffmpeg:text' && data.toolParams?.ffmpegText === request.title) titleFound = true;
    if (data.modelId === SEQUENCE_MODEL_ID) {
      const timeline = describeSequence(g, id);
      ratio ??= timeline.aspectRatio;
      if (timeline.layers.some(l => l.kind === 'text' && l.text === request.title)) titleFound = true;
    }
    if (getNodeOutputPortType(node, g.catalog) === 'video' || id === finalId) ratio ??= data.aspectRatio;
  }
  const final = finalId ? byId.get(finalId) : undefined;
  if (final && request.outputType && getNodeOutputPortType(final, g.catalog) !== request.outputType) issues.push(`${final.id}: expected ${request.outputType} output`);
  if (request.aspectRatio && ratio !== request.aspectRatio) issues.push(`Expected aspectRatio ${request.aspectRatio}, got ${ratio ?? 'unknown'}`);
  if (final && request.durationSeconds) {
    const duration = expectedNodeMedia(g, final.id)?.durationSec;
    if (!duration || Math.abs(duration - request.durationSeconds) > 0.05) issues.push(`Expected duration ${request.durationSeconds}s, got ${duration ?? 'unknown'}`);
  }
  if (request.characterId && !characterFound) issues.push('Requested character is missing from output path');
  if (request.title && !titleFound) issues.push('Requested title layer is missing from output path');
  if (request.narration) {
    const lines = speech.length ? speech : plannedSpeech;
    const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
    if (!['', ' '].some(joiner => normalize(lines.join(joiner)) === normalize(request.narration!))) issues.push('Narration does not match the verbatim transcript');
  }
  return { ok: !issues.length, finalNodeId: finalId, directors, issues, warnings };
}
