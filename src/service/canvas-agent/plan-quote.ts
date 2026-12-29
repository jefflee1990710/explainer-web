import { tool } from 'ai';
import { z } from 'zod';
import { canvasResolutionSchema, type CanvasNode } from '@/model/canvas';
import { addUsd, mulUsd } from '@/service/billing/usd';
import { modelRestrictions, nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { determineNodeExecutionDecision } from '@/service/canvas/core/upstream';
import { expectedNodeMedia } from '@/service/canvas/core/edit-media';
import { downstreamNodeIds } from '@/service/canvas/core/stale-outputs';
import { agentModels, type CanvasAgentWorkingGraph as Graph } from './working-graph';
import { affectedModelNodes } from './affected-nodes';
import { price } from './workflow-tools';
import { writerSpec } from './scene-tools';
import type { PlanningBudget } from './planning-budget';

const step = z.object({
  modelId: z.string().min(1), count: z.number().int().min(1).max(200).optional(),
  durationSeconds: z.number().positive().optional(), resolution: canvasResolutionSchema.optional(),
  referenceImages: z.number().int().min(0).max(30).optional(),
  timelineSeconds: z.number().positive().optional().describe('Net seconds contributed per clip after trims and overlaps; count each interval only once.'),
});
const option = z.object({
  tier: z.enum(['Starter', 'Premium', 'Requested']), steps: z.array(step).max(200),
  existingNodeIds: z.array(z.string()).max(200).optional().describe('Unmodified dependencies; completed current outputs reused.'),
});
const request = z.object({
  targetSeconds: z.number().positive().optional(), maxUsd: z.number().nonnegative().optional(),
  options: z.array(option).min(1).max(3),
});
type Row = { modelId?: string; count: number; costUsd: number | null; reason?: string };

// Traverse all affected branches backwards, stopping at reusable outputs and counting shared inputs once.
function dependencies(g: Graph, ids: string[]): Row[] {
  const byId = new Map(g.nodes.map(node => [node.id, node]));
  const reverse = g.edges.filter(e => {
    const node = byId.get(e.target);
    return !node || determineNodeExecutionDecision(node) !== 'reuse';
  }).map(e => ({ ...e, source: e.target, target: e.source }));
  return downstreamNodeIds(reverse, ids).flatMap(id => {
    const node = byId.get(id);
    if (node && (node.type !== 'model' || determineNodeExecutionDecision(node) === 'reuse')) return [];
    return [{ ...price(g, id), count: 1 }];
  });
}

function plannedStep(g: Graph, item: z.infer<typeof step>): Row {
  const { durationSeconds, count = 1, referenceImages = 0 } = item;
  let modelId = item.modelId;
  if (modelId === 'scene-writer') {
    try { modelId = writerSpec(g, referenceImages ? 'character' : undefined).id; }
    catch { return { modelId, count, costUsd: null, reason: 'No compatible scene writer' }; }
  }
  const spec = agentModels(g).find(m => m.id === modelId);
  const invalid = (reason: string) => ({ modelId, count, costUsd: null, reason });
  if (!spec) return invalid('Unknown or unavailable model');
  const resolution = item.resolution ?? (spec.supportsResolution ? modelRestrictions(spec).defaultResolution ?? '2k' : undefined);
  const node: CanvasNode = { id: 'planned', type: 'model', position: { x: 0, y: 0 }, data: { modelId, durationSeconds, resolution } };
  const edges = Array.from({ length: referenceImages }, (_, i) => ({ id: String(i), source: String(i), target: node.id, sourceHandle: 'output', targetHandle: 'refImages' }));
  const issues = nodeRestrictionIssues(node, edges, spec, g.catalog, false);
  if (issues.length) return invalid(issues.join('; '));
  if (modelId === 'ffmpeg:image-to-video' && (!durationSeconds || durationSeconds < 1 || durationSeconds > 30)) return invalid('Still clips require 1–30 seconds each');
  if (item.timelineSeconds && item.timelineSeconds > (durationSeconds ?? spec.defaultDurationSeconds ?? Infinity)) return invalid('Clip shorter than its timeline contribution');
  return { ...price({ ...g, nodes: [node], edges }, node.id, durationSeconds), count };
}

export function assessPlan(rows: Row[], budget: PlanningBudget, maxUsd?: number) {
  const limit = Math.min(budget.walletUsd === 'unlimited' ? Infinity : budget.walletUsd,
    budget.projectRemainingUsd ?? Infinity, budget.flowUsd ?? Infinity, maxUsd ?? Infinity);
  const subtotalUsd = rows.reduce((sum, r) => addUsd(sum, mulUsd(r.costUsd ?? 0, r.count)), 0);
  const unknown = rows.some(r => r.costUsd === null);
  const blocked = subtotalUsd > limit || rows.some(r => (r.costUsd ?? 0) > (budget.nodeUsd ?? Infinity)) ||
    (unknown && (subtotalUsd >= limit || budget.nodeUsd === 0));
  return { rows, subtotalUsd, totalUsd: unknown ? null : subtotalUsd, affordable: blocked ? false : unknown ? null : true };
}

// Quotes are turn-local planning evidence, never execution consent or a reservation.
export function createPlanQuoter(g: Graph, budget: PlanningBudget) {
  const quotes: { tier: string; estimate: ReturnType<typeof assessPlan>; seconds?: number; maxUsd?: number }[] = [];
  // A numeric ceiling in a direct user instruction wins over a looser tool argument.
  const cap = g.userMessage.match(/(?:budget(?:\s+(?:of|is|limit))?|fit|at most|no more than|up to|預算(?:上限)?(?:為|是)?|最多)\s*[:：]?\s*(?:US\$|USD|\$)?\s*(\d+(?:\.\d+)?)\s*(?:USD|美元|美金|credits?\b)/i)
    ?? g.userMessage.match(/(?:budget(?:\s+(?:of|is|limit))?|fit|at most|no more than|up to|預算(?:上限)?(?:為|是)?|最多)\s*[:：]?\s*(?:US\$|USD|\$)\s*(\d+(?:\.\d+)?)(?![\d,])/i);
  const explicitMax = cap ? Number(cap[1]) : undefined;
  const duration = g.userMessage.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(?:seconds?\b|secs?\b|s\b|秒)/gi);
  const explicitSeconds = duration?.length === 1 && /(?:video|film|reel|影片|短片|視頻|视频)/i.test(g.userMessage)
    ? Number.parseFloat(duration[0]) : undefined;
  const message = g.userMessage.toLowerCase();
  const named = agentModels(g).filter(m => message.includes(m.id.toLowerCase()) || (m.name.length >= 5 && message.includes(m.name.toLowerCase())));
  const original = new Map(g.nodes.map(n => [n.id, n.data]));
  let compared = false;
  const quote = tool({
    description: 'Read-only full prospective Run estimate BEFORE editing. Include every model (including writers, TTS, audio, captions, FFmpeg and Sequence), repeated shots, exact settings, references, unchanged upstream IDs. Compare same-length Starter and Premium. Null means uncertain, not free. No approval.',
    inputSchema: request,
    execute: async ({ options, targetSeconds, maxUsd }) => {
      if (explicitMax !== undefined) maxUsd = Math.min(explicitMax, maxUsd ?? Infinity);
      targetSeconds = explicitSeconds ?? targetSeconds;
      if (!g.ops.length) compared ||= options.length > 1;
      const results = options.map(({ tier, steps, existingNodeIds }) => {
        const rows = [...dependencies(g, existingNodeIds ?? []), ...steps.map(s => plannedStep(g, s))];
        const timeline = steps.reduce((t, s) => t + (s.timelineSeconds ?? 0) * (s.count ?? 1), 0);
        const durationMatches = !targetSeconds || Math.abs(timeline - targetSeconds) <= 0.05;
        const estimate = assessPlan(rows, budget, maxUsd);
        if (!g.ops.length && durationMatches && rows.length && estimate.affordable !== false) quotes.push({ tier, estimate, seconds: targetSeconds, maxUsd });
        return { tier, ...estimate, durationMatches, timeline, affordable: durationMatches ? estimate.affordable : false };
      });
      return { results, preferred: results.filter(r => r.affordable).sort((a,b) => a.subtotalUsd - b.subtotalUsd)[0]?.tier };
    },
  });
  // If the model tried to write an unaffordable draft, offer a priced visual
  // comparison instead of asking the user to invent their own cheaper plan.
  function alternative(zh: boolean) {
    const kling = 'higgsfield:kling-video/v4.5-preview';
    const existing = g.nodes.filter(n=>original.has(n.id) && n.data.modelId===kling && n.data.durationSeconds===5);
    const seconds = explicitSeconds ?? (existing.length === 3 && /reduce|降低/.test(message) ? 15 : undefined);
    if (!seconds || seconds < 10 || seconds > 60 || seconds % 5 || !/video|film|reel|影片|短片|工作流|workflow/i.test(message)) return;
    const count = seconds / 5;
    const sequence = {modelId:'ffmpeg:sequence'};
    const estimate = (steps:z.infer<typeof step>[])=>assessPlan(steps.map(s=>plannedStep(g,s)),budget,explicitMax);
    const premium = estimate([{modelId:kling,count,durationSeconds:5,resolution:'1080p'},sequence]);
    if (premium.affordable!==false || premium.totalUsd===null) return;
    const stills = (n:number)=>[{modelId:'openrouter:bytedance-seed/seedream-5-5',resolution:'1k' as const,count:n},
      {modelId:'ffmpeg:image-to-video',durationSeconds:5,count:n},sequence];
    const mixed = estimate([{modelId:'openrouter:meta/muse-video-2',durationSeconds:5,resolution:'720p'},...stills(count-1)]);
    const starter = mixed.affordable ? mixed : estimate(stills(count));
    if (!starter.affordable) return;
    const wallet = budget.walletUsd==='unlimited' ? '∞' : `$${budget.walletUsd}`;
    const detail = mixed.affordable ? `Muse 720p 5s + ${count-1}` : String(count);
    return { question: zh
      ? `可用 ${wallet}。${seconds} 秒純畫面示例（直接提示、無參考圖）：Starter $${starter.totalUsd}，${detail} 張動態圖片；Premium $${premium.totalUsd}，${count} 段 Kling 1080p。均含字幕疊字及合成，不含配音。未改動或扣款。想先看哪個方案？`
      : `Available ${wallet}. ${seconds}s visual example (direct prompts, no references): Starter $${starter.totalUsd}, ${detail} animated stills; Premium $${premium.totalUsd}, ${count} Kling 1080p shots. Both include text and assembly, no voice. No changes or charges. Which would you like to review?`,
      options:[{id:'starter',label:zh?'建立 Starter 草稿':'Create Starter draft'},{id:'premium',label:zh?'查看 Premium 方案':'View Premium plan'}],allowMultiple:false,allowOther:true };
  }
  return { quote, alternative, review() {
    // Draft wording alone cannot spend credits. Reruns still go through execution approval.
    if (!g.executionRequest && !g.remainingWork?.length && g.ops.some(op => op.kind === 'update_node') &&
      g.ops.every(op => op.kind === 'mark_stale' || (op.kind === 'update_node' && original.has(op.nodeId) &&
        typeof op.patch.prompt === 'string' && Object.keys(op.patch).length === 1))) return 'allow';
    const affected = affectedModelNodes(g);
    const rows = dependencies(g, affected.map(n => n.id));
    const needsConsent = named.some(m => !affected.some(n => n.data.modelId === m.id)) ||
      /(?:reduce.{0,30}cost|cheaper|lower.cost|降低.{0,10}成本|省錢|節省|full.motion|全動態|kling|可靈|all.{0,18}ai.video|全.{0,8}AI.{0,5}影片|\b(?:1k|2k|4k|480p|720p|1080p)\b)/i.test(message);
    const changedSettings = needsConsent || affected.some(n => {
      const old = original.get(n.id);
      return old && (old.modelId !== n.data.modelId || old.resolution !== n.data.resolution || old.durationSeconds !== n.data.durationSeconds);
    });
    if (!rows.length || (!quotes.length && rows.every(r => r.costUsd === 0) && !explicitSeconds)) return changedSettings ? 'proposal' : 'allow';
    const outputs = affected.filter(n => !g.edges.some(e => e.source === n.id));
    const match = quotes.find(q => {
      const actual = assessPlan(rows, budget, q.maxUsd);
      if (actual.affordable === false || actual.subtotalUsd > q.estimate.subtotalUsd) return false;
      if (q.seconds && !outputs.some(n => Math.abs((expectedNodeMedia(g, n.id)?.durationSec ?? 0) - q.seconds!) <= 0.05)) return false;
      // Consume quoted quantities, including unknown writers. A cheaper unquoted substitution is not consent.
      const pool = q.estimate.rows.map(r => ({ ...r }));
      const covered = rows.every(r => {
        const slot = pool.find(p => p.count && p.modelId === r.modelId && p.costUsd === r.costUsd);
        if (!slot) return false;
        slot.count--;
        return true;
      });
      // Only an explicit continuation may leave quoted future steps unbuilt.
      return covered && (Boolean(g.remainingWork?.length) || pool.every(p => p.count === 0));
    });
    if (!match) return 'blocked';
    return compared || changedSettings || match.tier !== 'Requested' || match.estimate.affordable === null ? 'proposal' : 'allow';
  } };
}
