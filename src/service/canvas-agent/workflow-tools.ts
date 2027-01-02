import { isPlannerCard } from '@/service/canvas/directors/explainer-planner';
import { tool } from 'ai';
import { textCeiling } from '@/service/canvas/catalog/text-token-price';
import { z } from 'zod';
import { canvasAspectRatioSchema } from '@/model/canvas';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { wiredSourceMedia } from '@/service/canvas/core/edit-media';
import { readStyleTransferModelId, styleTransferImageModels, STYLE_TRANSFER_MODEL_ID } from '@/service/canvas/core/style-transfer';
import { isPlanDirectorNode, readDirectorPlan } from '@/service/canvas/directors/explainer-director';
import { affectedModelNodes } from './affected-nodes';
import type { CanvasAgentWorkingGraph } from './working-graph';
import { inspectWorkflow } from './workflow-validation';

const id = z.string().trim().min(1);
const scope = z.object({ nodeIds: z.array(id).min(1).max(200).optional() });
const validation = scope.extend({
  finalNodeId: id.optional(),
  outputType: z.enum(['image', 'video', 'audio', 'text']).optional(),
  aspectRatio: canvasAspectRatioSchema.optional(),
  durationSeconds: z.number().positive().optional(),
  narration: id.describe('Exact requested spoken transcript, in order.').optional(),
  characterId: id.optional(),
  title: id.describe('Exact requested text overlay.').optional(),
  allowDirector: z.boolean().optional(),
});
export type WorkflowRequest = z.infer<typeof validation>;

// Postflight must never turn an unrelated old draft or a speculative warning into a repair.
export function checkWorkflow(g: CanvasAgentWorkingGraph): string[] {
  const nodeIds = affectedModelNodes(g).map(n => n.id);
  return nodeIds.length ? inspectWorkflow(g, { nodeIds }).issues : [];
}

export function price(g: CanvasAgentWorkingGraph, nodeId: string, plannedSourceSeconds?: number) {
  const node = g.nodes.find(n => n.id === nodeId);
  const modelId = node?.data.modelId;
  const unknown = (reason: string) => ({ nodeId, modelId, costUsd: null, reason });
  if (!node || node.type !== 'model' || !modelId) return unknown('Missing model node');
  const style = modelId === STYLE_TRANSFER_MODEL_ID;
  const spec = style ? styleTransferImageModels(g.catalog).find(m => m.id === readStyleTransferModelId(node))
    : findCanvasModel(modelId, g.catalog);
  if (!spec || spec.available === false) return unknown('Model unavailable');
  if (isPlannerCard(modelId)) {
    return { nodeId, modelId, costUsd: 0, reason: 'Planning card only; estimate the generated workflow separately.' };
  }
  if (isPlanDirectorNode(node)) {
    if (!readDirectorPlan(node)) return unknown('Director planning is free; future generated clips are unknown');
    return { nodeId, modelId, costUsd: 0, reason: 'Planning only; select generated nodes separately' };
  }
  if (spec.basePriceUsd === null && spec.category !== 'text') return unknown('No catalog price');
  if (spec.provider === 'ffmpeg') return { nodeId, modelId, costUsd: estimateCanvasModelCostUsd(spec) };
  if (spec.category === 'text') {
    try { return { nodeId, modelId, costUsd: textCeiling(spec.id,node.data.prompt), reason:'Run Flow maximum hold; only actual tokens are billed' }; }
    catch { return unknown('No token price'); }
  }
  if (['scro:sketch-to-image', 'scro:depth-reframe', 'scro:video-style-transfer'].includes(modelId)) return unknown('Requires resolved model and inputs');
  const bySource = ['scro:auto-captions', 'scro:clean-speech'].includes(modelId) ||
    (spec.output.type === 'video' && spec.supportsDuration === false && !motionOutputType(modelId));
  const port = spec.inputs.some(p => p.required && p.id === 'refAudio') ? 'refAudio' : 'video';
  const sourceSeconds = bySource ? plannedSourceSeconds ?? wiredSourceMedia(g, nodeId, port).media?.durationSec : undefined;
  if (bySource && !sourceSeconds) return unknown('Source length unknown');
  const durationSeconds = port === 'refAudio' && sourceSeconds ? Math.max(5, Math.ceil(sourceSeconds)) : sourceSeconds ?? node.data.durationSeconds;
  const referenceImages = style ? 1 : g.edges.filter(e => e.target === nodeId && e.targetHandle === 'refImages').length;
  try {
    const costUsd = estimateCanvasModelCostUsd(spec, { durationSeconds, resolution: node.data.resolution, referenceImages });
    if (Number.isFinite(costUsd) && costUsd >= 0) return { nodeId, modelId, costUsd };
  } catch { /* A missing price is never a zero-dollar estimate. */ }
  return unknown('No catalog price');
}

export function workflowTools(g: CanvasAgentWorkingGraph) {
  return {
    validate_workflow: tool({
      description: 'Read-only. Check selected nodes (default all), or finalNodeId and its dependencies against requested output constraints. Supply nodeIds with finalNodeId to flag disconnected nodes. Review warnings before changing intentional variants.',
      inputSchema: validation,
      execute: async input => inspectWorkflow(g, input),
    }),
    estimate_workflow_cost: tool({
      description: 'Read-only USD estimate per selected model, once each regardless of cache. Defaults to all models. No implicit upstream, execution, approval or reservation. Unknowns require a later quote.',
      inputSchema: scope,
      execute: async ({ nodeIds }) => {
        const ids = new Set(nodeIds ?? g.nodes.filter(n => n.type === 'model').map(n => n.id));
        const breakdown = [...ids].map(nodeId => price(g, nodeId));
        const unknowns = breakdown.filter(row => row.costUsd === null);
        const knownSubtotalUsd = breakdown.reduce((sum, row) => sum + Math.round((row.costUsd ?? 0) * 10000), 0) / 10000;
        // Compare Run with a full rerun, preserving every requested node in the base estimate.
        const reusable = new Set(g.nodes.filter(n => ids.has(n.id) && n.type === 'model' &&
          n.data.status === 'completed' && n.data.outputUrl?.trim() && !isOutputStale(n.data)).map(n => n.id));
        const run = breakdown.filter(row => !reusable.has(row.nodeId));
        const largest = run.filter(row => (row.costUsd ?? 0) > 0).sort((a,b) => b.costUsd! - a.costUsd!)[0];
        const advice = {
          reusableNodeIds: [...reusable],
          runKnownSubtotalUsd: run.reduce((sum, row) => sum + Math.round((row.costUsd ?? 0) * 10000), 0) / 10000,
          runUnknownNodeIds: run.filter(row => row.costUsd === null).map(row => row.nodeId),
          largestKnownRunNodeId: largest?.nodeId,
        };
        return { currency: 'USD', breakdown, unknowns, knownSubtotalUsd, totalUsd: unknowns.length ? null : knownSubtotalUsd, advice };
      },
    }),
  };
}
