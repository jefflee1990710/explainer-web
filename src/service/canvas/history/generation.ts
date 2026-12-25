import { motionOutputType } from '../catalog/motion-models';
import { isImageEstimation } from '../core/image-estimation';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { createHash } from 'node:crypto';
import type { CanvasEdge, CanvasJob, CanvasNode, CanvasProject } from '@/model/canvas';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { modelPromptVars, resolveNodeInputs } from '@/service/canvas/core/graph';
import { markStaleOutputs } from '@/service/canvas/core/stale-outputs';

// Sort object keys only. Wire order and parameter arrays are significant.
function canonical(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
}

export function generationIdentity(node: CanvasNode, nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], catalog = STATIC_CANVAS_MODELS) {
  if (node.type !== 'model' || !node.data.modelId) return null;
  const spec = findCanvasModel(node.data.modelId, catalog);
  if (!spec || (spec.category !== 'image' && spec.category !== 'video' && !isImageEstimation(spec.id) && !motionOutputType(spec.id))) return null;
  const kind = spec.output.type;
  if (kind !== 'image' && kind !== 'video') return null;
  const resolved = resolveNodeInputs(node.id, nodes, edges, catalog);
  if (!resolved.ok) return null;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const wires = edges.filter(edge => edge.target === node.id).map(({ source, sourceHandle, targetHandle }) => {
    const upstream = byId.get(source);
    const data = upstream?.data;
    return { sourceHandle, targetHandle, type: upstream?.type, mediaUrl: data?.mediaUrl, outputUrl: data?.outputUrl,
      characterId: data?.characterId, text: data?.text, settings: data?.settings };
  });
  const { presetId, prompt, negativePrompt, aspectRatio, resolution, durationSeconds, videoPromptMode, seed, toolParams } = node.data;
  const payload = { model: spec.id, provider: spec.provider, providerModel: spec.providerModelId, defaultPreset: spec.defaultPresetId,
    kind, presetId, prompt, negativePrompt, aspectRatio, resolution, durationSeconds, videoPromptMode, seed, toolParams, wires,
    inputs: resolved.inputs, vars: modelPromptVars(node.id, nodes, edges, catalog) };
  const fingerprint = 'v1:' + createHash('sha256').update(JSON.stringify(payload, canonical)).digest('hex');
  return { fingerprint, modelId: spec.id, kind } as const;
}

// Restore only media from the immutable job. Never copy its execution settings or charge.
export function restoreGenerationNodes(project: Pick<CanvasProject, '_id' | 'nodes' | 'edges' | 'activeFlowRun' | 'parallelFlowRuns'>, nodeId: string, job: CanvasJob) {
  if (!job.canvasId.equals(project._id) || job.status !== 'completed' || !job.outputUrl?.trim()) return null;
  if (runningFlows(project).length || project.nodes.some(({ data }) =>
    data.status === 'queued' || data.status === 'running' || data.toolParams?.planStatus === 'planning')) return null;
  const node = project.nodes.find(n => n.id === nodeId);
  const key = node && generationIdentity(node, project.nodes, project.edges);
  if (!node || !key || key.modelId !== job.modelId || key.kind !== job.outputKind ||
      job.inputSnapshot?.generationFingerprint !== key.fingerprint) return null;
  const data = { ...node.data, outputUrl: job.outputUrl, outputKind: job.outputKind, status: 'completed' as const, lastJobId: job._id.toHexString() };
  for (const field of ['outputMeta', 'lastError', 'lastCostUsd', 'staleOutputUrl', 'outputClearedAt'] as const) delete data[field];
  if (job.motionArtwork) data.motionArtwork = job.motionArtwork;
  else delete data.motionArtwork;
  if (isImageEstimation(key.modelId)) {
    const meta = job.outputNodePatch?.outputMeta;
    if (!meta?.derivedFrom || meta.url !== job.outputUrl || meta.derivedFrom !== job.inputSnapshot.derivedFrom) return null;
    data.outputMeta = meta;
  }
  if (job.outputNodePatch?.klingDraft && job.nodeId === nodeId) data.klingDraft = job.outputNodePatch.klingDraft;
  else delete data.klingDraft;
  const nodes = node.data.outputUrl === job.outputUrl ? project.nodes : markStaleOutputs(project.nodes, project.edges, [nodeId]).nodes;
  return nodes.map(n => n.id === nodeId ? { ...node, data } : n);
}
