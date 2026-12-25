import { createHash, randomUUID } from 'node:crypto';
import { tool } from 'ai';
import { z } from 'zod';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { decodeScdl, encodeScdl } from '@/service/canvas/core/scdl/codec';
import { generationInputsChanged } from '@/service/canvas/core/scdl/local-state';
import { validateScdlGraph } from '@/service/canvas/core/scdl/validate';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { motionParamPreview, prepareMotionPatch } from './motion';
import { isPlanningModel } from './director-policy';
import { agentToolParamKeys, markStale, validateToolParamsForModel, type CanvasAgentWorkingGraph } from './working-graph';

const editSchema = z.object({
  revision: z.string().min(1),
  edits: z.array(z.object({ nodeId: z.string().min(1), fieldsXml: z.string().min(1) })).min(1),
});
const draftSchema = z.object({ draftId: z.string().min(1) });
type Edit = z.infer<typeof editSchema>;
const revisionOf = (xml: string) => createHash('sha256').update(xml).digest('hex').slice(0, 24);

// Decode typed fragments with the same grammar as the drawer. Never import identities or runtime state.
function parsePatch(g: CanvasAgentWorkingGraph, node: CanvasNode, xml: string) {
  const parsed = decodeScdl(`<scro-canvas version="1"><nodes><node id="patch" type="${node.type}" x="0" y="0">${xml}</node></nodes><connections/><groups/></scro-canvas>`);
  if (parsed.nodes.length !== 1 || parsed.edges.length || parsed.groups?.length) throw Error('Expected field elements only');
  const patch = parsed.nodes[0].data;
  const allowed = new Set(['label']);
  if (node.type === 'prompt') allowed.add('text');
  if (node.type === 'media') allowed.add('fileName');
  // Variable updates use update_settings for key checks and selective invalidation.
  const spec = findCanvasModel(node.data.modelId ?? '', g.catalog);
  if (node.type === 'model' && spec && !isPlanningModel(spec.id)) {
    for (const key of ['prompt', 'negativePrompt', 'seed', 'resolution', 'toolParams']) allowed.add(key);
    if (spec.supportsAspectRatio) allowed.add('aspectRatio');
    if (spec.output.type === 'video') {
      allowed.add('videoPromptMode');
      if (spec.supportsDuration !== false) allowed.add('durationSeconds');
    }
  }
  if (!Object.keys(patch).length) throw Error('No editable fields');
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw Error(`${node.id}: cannot edit ${key} here. Available: ${[...allowed].join(', ')}`);
  }
  if (patch.toolParams) {
    const error = validateToolParamsForModel(g, spec!.id, patch.toolParams);
    if (error) throw Error(error);
  }
  const motionError = prepareMotionPatch(node.data, patch);
  if (motionError) throw Error(motionError);
  if (patch.toolParams) patch.toolParams = { ...node.data.toolParams, ...patch.toolParams };
  return patch;
}

function prepare(g: CanvasAgentWorkingGraph, input: Edit) {
  if (revisionOf(encodeScdl(g)) !== input.revision) throw Error('Canvas changed. Read SCDL again.');
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const patches = new Map<string, CanvasNodeData>();
  const changed: string[] = [];
  for (const { nodeId, fieldsXml } of input.edits) {
    const node = byId.get(nodeId);
    if (!node || patches.has(nodeId)) throw Error(`Unknown or duplicate node: ${nodeId}`);
    const patch = parsePatch(g, node, fieldsXml);
    const data = { ...node.data, ...patch };
    if (generationInputsChanged(node.data, data)) {
      if (['queued', 'running'].includes(node.data.status ?? '')) throw Error(`${nodeId} is generating`);
      const spec = findCanvasModel(data.modelId ?? '', g.catalog);
      const issues = spec ? nodeRestrictionIssues({ ...node, data }, g.edges, spec, g.catalog, false) : [];
      if (issues.length) throw Error(`${nodeId}: ${issues.join(' | ')}`);
      changed.push(nodeId);
    }
    patches.set(nodeId, patch);
  }
  const nodes = g.nodes.map(n => {
    const patch = patches.get(n.id);
    if (!patch) return n;
    const data = { ...n.data, ...patch };
    if (JSON.stringify(data) !== JSON.stringify(n.data)) return { ...n, data };
    patches.delete(n.id);
    return n;
  });
  // Metadata cannot change ports. Legacy drafts with missing models still support renaming.
  if (changed.length) validateScdlGraph({ nodes, edges: g.edges, groups: g.groups }, g.catalog, g);
  return { nodes, patches, changed };
}

function guarded<T>(action: () => T) {
  try { return action(); } catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
}

export function scdlTools(g: CanvasAgentWorkingGraph) {
  // Drafts live only within this tool loop. Recheck the revision even after a successful validation.
  let draft: { id: string; input: Edit } | undefined;
  function resolve(id: string) {
    if (!draft || draft.id !== id) throw Error('Unknown draft. Call edit_scdl first.');
    return prepare(g, draft.input);
  }
  return {
    read_scdl: tool({
      description: 'Read editable SCDL XML and revision. Optional nodeIds return a subset; labelsOnly omits large fields for batch renames.',
      inputSchema: z.object({ nodeIds: z.array(z.string()).optional(), labelsOnly: z.boolean().optional() }),
      execute: async ({ nodeIds, labelsOnly }) => {
        const full = encodeScdl(g);
        const ids = new Set(nodeIds);
        // Keep the revision tied to the full document, but project only safe editable fields.
        const nodes = g.nodes.filter(n => !nodeIds || ids.has(n.id)).map(n => {
          if (labelsOnly) return { ...n, data: { label: n.data.label } };
          const data = { ...n.data };
          delete data.mediaUrl;
          delete data.motionArtwork;
          if (data.toolParams) {
            data.toolParams = { ...data.toolParams };
            delete data.toolParams.motionScene;
            if (data.modelId && motionOutputType(data.modelId)) {
              const allowed = agentToolParamKeys(g, data.modelId) ?? [];
              data.toolParams = motionParamPreview(Object.fromEntries(Object.entries(data.toolParams).filter(([key]) => allowed.includes(key))));
            }
          }
          return { ...n, data };
        });
        const xml = encodeScdl(nodeIds || labelsOnly ? { nodes, edges: [] } : { ...g, nodes });
        return { revision: revisionOf(full), xml };
      },
    }),
    edit_scdl: tool({
      description: 'Stage one batch of existing-node XML field upserts. One entry per node, fieldsXml contains only typed <field> elements. Omitted fields stay unchanged. toolParams merges by key. Returns draftId; call apply_scdl to commit.',
      inputSchema: editSchema,
      execute: async input => guarded(() => {
        const { patches } = prepare(g, input);
        draft = { id: randomUUID(), input };
        return { draftId: draft.id, changedNodes: patches.size };
      }),
    }),
    validate_scdl: tool({
      description: 'Check a staged draft without applying it and report which generation inputs change.',
      inputSchema: draftSchema,
      execute: async ({ draftId }) => guarded(() => {
        const { patches, changed } = resolve(draftId);
        return { ok: true, changedNodes: patches.size, generationInputsChanged: changed };
      }),
    }),
    apply_scdl: tool({
      description: 'Revalidate and atomically apply a staged draft to the working graph. Does not run nodes.',
      inputSchema: draftSchema,
      execute: async ({ draftId }) => guarded(() => {
        const { nodes, patches, changed } = resolve(draftId);
        const next = { ...g, nodes, ops: [...g.ops] };
        for (const [nodeId, patch] of patches) next.ops.push({ kind: 'update_node', nodeId, patch });
        if (changed.length) markStale(next, changed);
        g.nodes = next.nodes;
        g.ops = next.ops;
        draft = undefined;
        return { ok: true, changedNodes: patches.size };
      }),
    }),
  };
}
