import { messageThreadFilter } from './thread-scope';
// Quotes reuse the executor's real preflight, but stop before claims, charges and dispatch.
import { createHash, randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { canvasAgentMessagesCollection, canvasProjectsCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import type { CanvasProject } from '@/model/canvas';
import type { CanvasAgentExecutionQuote, CanvasAgentExecutionRequest } from '@/model/canvas-agent';
import { readOwnedCanvas } from '@/service/canvas/use-cases/graph-edit';
import { getCanvasModelCatalog } from '@/service/canvas/catalog/model-catalog';
import { submitCanvasNodeJob } from '@/service/canvas/execution/jobs/submit';
import { admitFlow, startCanvasFlowRun } from '@/service/canvas/execution/flow/run';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { hasDirectorIntent, DIRECTOR_ERROR } from './director-policy';
import { executionSettings } from './execution-approval';
import { determineNodeExecutionDecision } from '@/service/canvas/core/upstream';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { computeExecutionWaves } from '@/service/canvas/core/graph';
import { canvasTextUserRates } from '@/service/canvas/catalog/text-token-price';

export function executionFingerprint(project: CanvasProject): string {
  // Positions do not affect execution, but every input, output, group and runtime state does.
  return createHash('sha256').update(JSON.stringify({nodes: project.nodes.map(n => ({id:n.id,type:n.type,data:n.data})), edges: project.edges, groups: project.groups, flow: project.activeFlowRun, parallelFlowRuns: project.parallelFlowRuns})).digest('hex');
}
class Prepared extends Error { constructor(readonly cost: number) { super('preview-ready'); } }
export const executionQuoteDeps = {readProject:readOwnedCanvas,getCatalog:getCanvasModelCatalog,submit:submitCanvasNodeJob};
export async function quoteCanvasAgentExecution(userId: string, canvasId: string, request: CanvasAgentExecutionRequest, deps = executionQuoteDeps): Promise<CanvasAgentExecutionQuote> {
  const project = await deps.readProject(userId, canvasId);
  if (!project) throw new Error('Canvas not found');
  const catalog = await deps.getCatalog();
  const quote: CanvasAgentExecutionQuote = { id: randomUUID(), request: {...request,nodeIds:[...new Set(request.nodeIds)]}, expiresAt: new Date(Date.now()+300_000).toISOString(), fingerprint: executionFingerprint(project), nodes: [], totalUsd: 0, unknownPrice: false, blockers: [] };
  if (!quote.request.nodeIds.length || quote.request.nodeIds.length > 200) quote.blockers.push('Invalid execution scope');
  if (runningFlows(project).length) quote.blockers.push('A flow is already running');
  try { computeExecutionWaves(project.nodes, project.edges); }
  catch { quote.blockers.push('Canvas contains a cycle; execution cannot start'); }
  for (const id of quote.request.nodeIds) {
    const node = project.nodes.find(n => n.id === id);
    if (!node || node.type !== 'model') { quote.blockers.push(`Not an executable node: ${id}`); continue; }
    if (hasDirectorIntent(node.data)) { quote.blockers.push(DIRECTOR_ERROR); continue; }
    const spec = catalog.find(s => s.id === node.data.modelId);
    const decision = determineNodeExecutionDecision(node, request.mode === 'rerun');
    const willRun = decision !== 'reuse';
    const row: CanvasAgentExecutionQuote['nodes'][number] = { id, label: node.data.label || id, costUsd: willRun ? null : 0, willRun };
    if (willRun && spec?.category === 'text') {
      try { row.tokenRates = canvasTextUserRates(spec.id); }
      catch { quote.blockers.push(`${row.label}: token price unavailable`); }
    }
    quote.nodes.push(row);
    if (decision === 'waiting') { quote.blockers.push(`${row.label}: already queued/running`); quote.unknownPrice ||= willRun; continue; }
    if (!willRun) continue;
    if (spec?.available === false) { quote.blockers.push(`${row.label}: model unavailable`); quote.unknownPrice = true; continue; }
    try {
      const result = await deps.submit({clerkUserId:userId,canvasId,nodeId:id,queueToWorker:true}, {findCanvasProject:async()=>project,getCatalog:async()=>catalog}, {prepared: cost => { throw new Prepared(cost); }});
      if (!result.ok) {
        // Dependencies explicitly in this scope will be produced by earlier waves; never add any implicitly.
        const upstream = result.missingUpstreamNodeIds ?? [];
        const deferred = result.code === 'INVALID_INPUTS' && upstream.length > 0 && upstream.every(id => quote.request.nodeIds.includes(id)) && (result.missingRequiredFields ?? []).every(port => project.edges.some(e => e.target === id && e.targetHandle === port && upstream.includes(e.source)));
        if (!deferred) quote.blockers.push(`${row.label}: ${result.error}`);
      }
    } catch (error) {
      if (error instanceof Prepared) row.costUsd = spec?.category === 'text' ? null : error.cost;
      else throw error;
    }
    if (row.costUsd === null) quote.unknownPrice = true;
    else quote.totalUsd = Math.round((quote.totalUsd + row.costUsd)*10000)/10000;
  }
  return quote;
}

export const executionConfirmDeps = {admitFlow,messages:canvasAgentMessagesCollection,projects:canvasProjectsCollection,client:getClientPromise,readProject:readOwnedCanvas,quote:quoteCanvasAgentExecution,startFlow:startCanvasFlowRun};
export async function confirmCanvasAgentExecution(userId: string, canvasId: string, messageId: string, quoteId: string, deps = executionConfirmDeps, threadId?: string) {
  if (!ObjectId.isValid(canvasId) || !ObjectId.isValid(messageId)) return {ok:false as const,error:'Invalid confirmation'};
  const messages = await deps.messages();
  const identity = {_id:new ObjectId(messageId),canvasId:new ObjectId(canvasId),clerkUserId:userId,...messageThreadFilter(threadId)};
  const message = await messages.findOne(identity);
  const saved = message?.executionQuote;
  if (!saved || saved.id !== quoteId || message.executionConfirmedAt) return {ok:false as const,error:'Confirmation expired or already used'};
  const fresh = await deps.quote(userId,canvasId,saved.request);
  const changed = Date.parse(saved.expiresAt) < Date.now() || fresh.fingerprint !== saved.fingerprint || JSON.stringify(fresh.nodes)!==JSON.stringify(saved.nodes) || fresh.totalUsd!==saved.totalUsd || fresh.unknownPrice!==saved.unknownPrice || JSON.stringify(fresh.blockers)!==JSON.stringify(saved.blockers);
  if (changed) {
    await messages.updateOne({...identity,'executionQuote.id':quoteId,executionConfirmedAt:{$exists:false}},{$set:{executionQuote:fresh}});
    return {ok:false as const,error:'Canvas, price or inputs changed. Review and confirm the new quote.',quote:fresh};
  }
  if (fresh.blockers.length) return {ok:false as const,error:fresh.blockers.join('\n'),quote:fresh};
  const project = await deps.readProject(userId,canvasId);
  if (!project || executionFingerprint(project)!==fresh.fingerprint) return {ok:false as const,error:'Canvas changed; request a new quote'};
  const ids = fresh.nodes.filter(n=>n.willRun).map(n=>n.id);
  if (!ids.length) return {ok:false as const,error:'All selected nodes already completed. Request rerun to regenerate.'};
  const client = await deps.client();
  const projects = await deps.projects();
  const result = await deps.startFlow({clerkUserId:userId,canvasId,nodeIds:ids,rerunNodeIds:ids}, {
    // Consume the quote and install the exact flow in one CAS transaction. Two tabs cannot spend twice.
    setActiveFlowRun: async (_canvasId,_userId,run) => deps.admitFlow(project,run,async session=>{
      run.assistantApproval = {
        settings:executionSettings(project.nodes,project.edges,ids),
        costs:Object.fromEntries(fresh.nodes.filter(n=>n.willRun).map(n=>[n.id,n.costUsd])),
        tokenRates:Object.fromEntries(fresh.nodes.filter(n=>n.willRun && n.tokenRates).map(n=>[n.id,n.tokenRates!])),
      };
      const claimed = await messages.updateOne({...identity,'executionQuote.id':quoteId,executionConfirmedAt:{$exists:false}},{$set:{executionConfirmedAt:new Date()}},{session});
      if (claimed.modifiedCount!==1) return false;
      const written = await projects.updateOne({_id:project._id,...canvasMemberFilter(userId),...{executionBudget:'executionBudget' in project ? project.executionBudget : {$exists:false}},nodes:project.nodes,edges:project.edges,groups:project.groups??{$exists:false},editorUserIds:project.editorUserIds??{$exists:false},activeFlowRun:project.activeFlowRun??{$exists:false},parallelFlowRuns:project.parallelFlowRuns??{$exists:false}},{$set:{activeFlowRun:run,updatedAt:new Date()}},{session});
      if(written.modifiedCount!==1) throw new Error('Canvas changed; request a new confirmation');
      return true;
    },Promise.resolve(client)),
  });
  return result.ok ? {ok:true as const,flowRunId:result.activeFlowRun.flowRunId} : result;
}
