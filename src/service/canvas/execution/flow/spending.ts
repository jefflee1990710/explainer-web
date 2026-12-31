import type { CanvasFlowRunState, CanvasJob, CanvasProject } from '@/model/canvas';
import type { CanvasBudgetIssue } from '@/model/canvas-budget';
import type { CanvasModelSpec } from '@/model/canvas-model';
import type { ExecutionBudget } from '@/service/canvas-agent/planning-budget';
import { addUsd } from '@/service/billing/usd';
import { flowWriteIds } from '../../core/active-flows';
import { determineNodeExecutionDecision } from '../../core/upstream';
import { resolveNodeInputs } from '../../core/graph';
import { findCanvasModel } from '../../catalog/model-catalog';
import { textCeiling } from '../../catalog/text-token-price';
import { wiredSourceMedia } from '../../core/edit-media';
import { prepareCanvasQuote } from '../jobs/prepare-quote';
import { resolveDeps } from '../jobs/deps';
import { prepareSketchToImageRun, SKETCH_TO_IMAGE_MODEL_ID } from '../../core/sketch-to-image';
import { prepareStyleTransferRun, STYLE_TRANSFER_MODEL_ID } from '../../core/style-transfer';

export type FlowCost = { nodeId: string; usd: number; metered?: boolean };
export type FlowQuote = { costs: FlowCost[]; requiredUsd: number; unbounded: boolean };

export async function quoteFlow(project: CanvasProject, run: CanvasFlowRunState, catalog: CanvasModelSpec[]): Promise<FlowQuote> {
  const quote: FlowQuote = { costs: [], requiredUsd: 0, unbounded: false };
  const nodes = new Map(project.nodes.map(n => [n.id,n]));
  const deps = resolveDeps();
  const payer = run.runnerUserId ?? project.clerkUserId;
  for (const nodeId of flowWriteIds(run)) {
    const node = nodes.get(nodeId);
    if (!node) { quote.unbounded = true; continue; }
    if (determineNodeExecutionDecision(node,run.rerunAll || run.rerunNodeIds?.includes(nodeId)) === 'reuse') continue;
    const spec = findCanvasModel(node.data.modelId ?? '',catalog);
    if (!spec || spec.basePriceUsd === null) { quote.unbounded = true; continue; }
    if (spec.category === 'text') {
      const usd = textCeiling(spec.id,node.data.prompt ?? '');
      quote.costs.push({nodeId,usd,metered:true});
      quote.requiredUsd = addUsd(quote.requiredUsd,usd);
      continue;
    }
    const check = resolveNodeInputs(nodeId,project.nodes,project.edges,catalog);
    const wires = project.edges.filter(e=>e.target===nodeId);
    const inputs = check.ok ? check.inputs : {refImages:[],videos:[]};
    // Missing upstream URLs still count as references; placeholders never leave this quote.
    const refs = wires.filter(e=>e.targetHandle==='refImages').length;
    const pending = { ...inputs, refImages: [...inputs.refImages] };
    while (pending.refImages.length < refs) pending.refImages.push('pending:'+pending.refImages.length);
    let activeSpec = spec, activeInputs = pending;
    if (spec.id === SKETCH_TO_IMAGE_MODEL_ID || spec.id === STYLE_TRANSFER_MODEL_ID) {
      const prepare = spec.id === SKETCH_TO_IMAGE_MODEL_ID ? prepareSketchToImageRun : prepareStyleTransferRun;
      const edited = prepare(node,pending,catalog);
      if (!edited.ok) { quote.unbounded = true; continue; }
      activeSpec = edited.spec; activeInputs = edited.inputs;
    }
    const mediaPriced = ['scro:auto-captions','scro:clean-speech'].includes(spec.id);
    const audioPriced = spec.id==='scro:talking-head' || spec.providerModelId?.includes('heygen-avatar');
    let quotedNode = node;
    if ((mediaPriced || audioPriced) && !check.ok) {
      const seconds = wiredSourceMedia(project,nodeId,mediaPriced?'video':'refAudio').media?.durationSec;
      if (!seconds) { quote.unbounded=true; continue; }
      quotedNode={...node,data:{...node.data,durationSeconds:audioPriced?Math.max(5,Math.ceil(seconds)):seconds}};
    }
    const result = await prepareCanvasQuote({node:quotedNode,spec,activeSpec,inputs:pending,activeInputs,catalog,clerkUserId:payer},deps);
    if (!result.ok) { quote.unbounded = true; continue; }
    quote.costs.push({nodeId,usd:result.costUsd});
    quote.requiredUsd = addUsd(quote.requiredUsd,result.costUsd);
  }
  return quote;
}

export function budgetIssue(quote: FlowQuote, budget: ExecutionBudget): CanvasBudgetIssue | undefined {
  const { requiredUsd, unbounded } = quote;
  const availableUsd = budget.walletUsd === 'unlimited' ? requiredUsd : budget.walletUsd;
  const limit = Math.min(budget.flowUsd ?? Infinity,budget.projectRemainingUsd ?? Infinity);
  const nodeLimitUsd = budget.nodeUsd;
  const nodeBlocked = nodeLimitUsd !== undefined && quote.costs.some(c=>c.usd>nodeLimitUsd);
  if (!unbounded && !nodeBlocked && requiredUsd <= Math.min(availableUsd,limit)) return;
  return { requiredUsd, availableUsd, ...(unbounded && {unbounded}),
    ...(nodeBlocked && {nodeLimitUsd}),
    ...(Number.isFinite(limit) && {canvasRemainingUsd:limit}) };
}

// Fixed jobs debit on insertion. Metered jobs hold their cap until actual settlement.
export function outstandingUsd(costs: FlowCost[], jobs: Pick<CanvasJob,'nodeId'|'status'|'chargedUsd'>[]) {
  const byNode = new Map(jobs.map(job=>[job.nodeId,job]));
  let total = 0;
  for (const cost of costs) {
    const job = byNode.get(cost.nodeId);
    if (!job || (cost.metered && !job.chargedUsd && (job.status==='queued' || job.status==='running'))) total = addUsd(total,cost.usd);
  }
  return total;
}
