'use server';

import { requireAppUser } from '@/service/auth';
import { reserveExplainerPlan } from '@/dao/explainer-planning';
import { readOwnedCanvas } from '@/service/canvas/use-cases/graph-edit';
import { buildExplainerGraph, explainerVideoSchema } from '@/service/canvas/core/explainer-video';
import { generateExplainerPlan } from '@/service/canvas/use-cases/explainer-video';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { validateScdlGraph } from '@/service/canvas/core/scdl/validate';
import { canvasNodeSchema, canvasEdgeSchema } from '@/model/canvas';

// Return an isolated draft. The workspace checks that the brief is still current before insertion.
export async function planExplainerVideoAction(canvasId: string, brief: unknown) {
  const user = await requireAppUser();
  const settings = explainerVideoSchema.safeParse(brief);
  if (!settings.success) return { error: 'settings' } as const;
  if (typeof canvasId !== 'string' || !await readOwnedCanvas(user.clerkUserId, canvasId)) {
    return { error: 'access' } as const;
  }
  if (!await reserveExplainerPlan(user.clerkUserId)) return { error: 'limit' } as const;
  try {
    const plan = await generateExplainerPlan(settings.data);
    const prefix = `ex-${crypto.randomUUID().slice(0, 12)}`;
    const graph = buildExplainerGraph(settings.data, plan, { x: 0, y: 0 }, prefix);
    const nodes = graph.nodes.map(node => canvasNodeSchema.parse(node));
    const edges = graph.edges.map(edge => canvasEdgeSchema.parse(edge));
    validateScdlGraph({ nodes, edges, groups: [] }, STATIC_CANVAS_MODELS);
    return { prefix, nodes, edges } as const;
  } catch (error) {
    // Do not expose provider payloads or the user's script in errors.
    console.warn('Explainer planning failed', error instanceof Error ? error.name : 'unknown');
    return { error: 'planning' } as const;
  }
}
