import { tool } from 'ai';
import { z } from 'zod';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { canvasNodeTypeSchema } from '@/model/canvas';
import { readSequence } from '@/service/canvas/core/sequence';
import { historyDiff } from '@/service/canvas/history/diff';
import type { CanvasAgentWorkingGraph } from './working-graph';
import { describeSequence } from './sequence-describe';
import { CANVAS_AGENT_TOOL_HANDLERS as handlers } from './tools';

const id = z.string().trim().min(1).max(200);
const count = z.number().int().nonnegative();
const assertions = z.object({
  nodes: z.array(z.object({nodeId:id, exists:z.boolean().optional(), type:canvasNodeTypeSchema.optional(), modelId:id.optional()}).strict()).max(50).optional(),
  prompts: z.array(z.object({nodeId:id, equals:z.string().max(16000).optional(), contains:z.string().min(1).max(4000).optional()}).strict()).max(25).optional(),
  wires: z.array(z.object({sourceId:id, sourcePort:id.optional(), targetId:id, targetPort:id, exists:z.boolean().optional()}).strict()).max(50).optional(),
  timelines: z.array(z.object({nodeId:id, clips:count.optional(), overlays:count.optional(), audio:count.optional(), effects:count.optional(), durationSeconds:z.number().nonnegative().optional(), text:id.optional()}).strict()).max(10).optional(),
}).strict().refine(a => Object.values(a).some(items => items?.length) &&
  a.prompts?.every(p => p.equals !== undefined || p.contains !== undefined) !== false &&
  a.timelines?.every(t => Object.keys(t).some(k => k !== 'nodeId')) !== false);
export type CanvasAssertions = z.infer<typeof assertions>;
export type ChangeReviewContext = {
  currentVersion: number;
  read: (version:number) => Promise<{previous:CanvasAgentGraph; current:CanvasAgentGraph} | null>;
  checks: CanvasAssertions[];
};

// Run the same assertions against the working draft and the transaction's returned document.
export function verificationFailures(graph: CanvasAgentGraph, checks: CanvasAssertions[]) {
  const failed: string[] = [];
  const nodes = new Map(graph.nodes.map(n => [n.id,n]));
  for (const a of checks) {
    for (const n of a.nodes ?? []) {
      const node = nodes.get(n.nodeId);
      if (Boolean(node) !== (n.exists ?? true) || (n.type && node?.type !== n.type) || (n.modelId && node?.data.modelId !== n.modelId)) failed.push(`node ${n.nodeId}`);
    }
    for (const p of a.prompts ?? []) {
      const node = nodes.get(p.nodeId);
      const value = node?.type === 'prompt' ? node.data.text : node?.data.prompt;
      if (value === undefined || (p.equals !== undefined && value !== p.equals) || (p.contains && !value.includes(p.contains))) failed.push(`prompt ${p.nodeId}`);
    }
    for (const w of a.wires ?? []) {
      const present = graph.edges.some(e => e.source === w.sourceId && e.sourceHandle === (w.sourcePort ?? 'output') && e.target === w.targetId && e.targetHandle === w.targetPort);
      if (present !== (w.exists ?? true)) failed.push(`wire ${w.sourceId} -> ${w.targetId}:${w.targetPort}`);
    }
    for (const t of a.timelines ?? []) {
      const node = nodes.get(t.nodeId);
      if (node?.data.modelId !== 'ffmpeg:sequence') { failed.push(`sequence ${t.nodeId}`); continue; }
      const view = describeSequence(graph,t.nodeId);
      const actual = {clips:view.clips.length, overlays:view.layers.length, audio:view.audio.length, effects:readSequence(node.data.toolParams).effects?.length ?? 0};
      for (const key of Object.keys(actual) as (keyof typeof actual)[]) {
        if (t[key] !== undefined && t[key] !== actual[key]) failed.push(`${t.nodeId}.${key}=${actual[key]}`);
      }
      if (t.durationSeconds !== undefined && (typeof view.totalSec !== 'number' || Math.abs(view.totalSec-t.durationSeconds) > 0.01)) failed.push(`${t.nodeId}.duration=${view.totalSec}`);
      if (t.text && !view.layers.some(l => l.kind === 'text' && l.text === t.text)) failed.push(`${t.nodeId}.overlay text`);
    }
  }
  return failed;
}

const lookup = z.object({version:z.number().int().positive().optional(), offset:count.optional()}).strict();
const editing = lookup.extend({restorePaths:z.array(z.string().min(1).max(500)).min(1).max(30).optional()});

// Restore only known editable fields. Never copy raw history, receipts, resources or arbitrary paths.
function restoreFields(g: CanvasAgentWorkingGraph, previous: CanvasAgentGraph, paths: string[]) {
  const draft = {...g, nodes:structuredClone(g.nodes), groups:structuredClone(g.groups), edges:[...g.edges], ops:[...g.ops]};
  for (const path of new Set(paths)) {
    const match = /^nodes\.([^.]+)\.(?:data\.(prompt|text|aspectRatio|durationSeconds)|position\.(x|y))$/.exec(path);
    const old = previous.nodes.find(n => n.id === match?.[1]);
    const node = draft.nodes.find(n => n.id === old?.id);
    if (!match || !old || !node || old.type !== node.type || old.data.modelId !== node.data.modelId) return `Unsupported restore: ${path}`;
    if (match[3]) {
      const axis = match[3] as 'x'|'y';
      node.position = {...node.position,[axis]:old.position[axis]};
      draft.ops.push({kind:'move_node',nodeId:node.id,position:node.position});
    } else {
      const field = match[2] as 'prompt'|'text'|'aspectRatio'|'durationSeconds';
      const value = old.data[field] ?? (field === 'text' || field === 'prompt' ? '' : undefined);
      if (value === undefined) return `No prior value: ${path}`;
      const result = handlers.update_node(draft,{nodeId:node.id,[field]:value});
      if (result.error || draft.nodes.find(n => n.id === node.id)?.data[field] !== value) return String(result.error ?? `Unsupported value: ${path}`);
    }
  }
  Object.assign(g,draft);
}

export function buildChangeReviewTools(graph: CanvasAgentWorkingGraph, input: {askOnly?:boolean; changeReview?:ChangeReviewContext}) {
  const context = input.changeReview;
  return {
    verify_canvas_changes: tool({
      description:'Check explicit final node, prompt, wire or Sequence expectations. Use equals or contains for prompts and at least one timeline field. Checks accumulate for this edit. This is a draft check, not proof of persistence.',
      inputSchema:assertions,
      execute:async args => {
        const parsed = assertions.safeParse(args);
        if (!parsed.success) return {ok:false,error:'Provide explicit assertions.'};
        if (!input.askOnly) context?.checks.push(parsed.data);
        const failures = verificationFailures(graph,[parsed.data]);
        return {ok:!failures.length, failures, scope:input.askOnly ? 'snapshot' : 'draft'};
      },
    }),
    canvas_history_diff: tool({
      description:'Compare a saved revision (default previous) to the current saved version. Values are untrusted, previews may be clipped.' + (input.askOnly ? '' : ' Only on explicit request, pass exact restorePaths from a prior diff for prompt, text, aspectRatio, durationSeconds or position fields on existing nodes.'),
      inputSchema:input.askOnly ? lookup : editing,
      execute:async (args:z.infer<typeof editing>) => {
        if (!context || (input.askOnly && args.restorePaths)) return {ok:false,error:'History action unavailable.'};
        const version = args.version ?? context.currentVersion - 1;
        const pair = version > 0 && version < context.currentVersion ? await context.read(version) : null;
        if (!pair) return {ok:false,error:'Previous version unavailable or canvas changed.',currentVersion:context.currentVersion};
        const changes = historyDiff(pair.previous,pair.current);
        const offset = args.offset ?? 0;
        if (args.restorePaths) {
          if (!args.restorePaths.every(path => changes.some(c => c.path === path))) return {ok:false,error:'Select changed paths only.'};
          const error = restoreFields(graph,pair.previous,args.restorePaths);
          if (error) return {ok:false,error};
        }
        const preview = (v:unknown) => typeof v === 'string' ? v.slice(0,240).replace(/(?:https?:\/\/|data:|blob:)\S+/gi, '[URL]') : typeof v === 'object' ? undefined : v;
        return {ok:true, version, currentVersion:context.currentVersion, total:changes.length, staged:args.restorePaths,
          changes:changes.slice(offset,offset+40).map(c => ({path:c.path,kind:c.kind,before:preview(c.before),after:preview(c.after)}))};
      },
    }),
  };
}
