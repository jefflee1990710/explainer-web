'use server';

import type { CanvasMediaMeta } from '@/model/canvas';
import { reservePixelPlan } from '@/dao/explainer-planning';
import { requireAppUser } from '@/service/auth';
import { pixelBriefSchema } from '@/service/canvas/core/pixel-explainer/plan';
import { currentMediaMeta } from '@/service/canvas/core/media-meta';
import { readOwnedCanvas } from '@/service/canvas/use-cases/graph-edit';
import { fillMissingMediaMeta } from '@/service/canvas/use-cases/media-meta';
import { generatePixelPlan, PixelRefusal, suggestPixelTopics } from '@/service/canvas/use-cases/pixel-explainer';

type Failure = { error: 'settings' | 'access' | 'limit' | 'planning' } | { error: 'refused'; reason: string };

async function guard(canvasId: string): Promise<Failure | undefined> {
  const user = await requireAppUser();
  if (typeof canvasId !== 'string' || !await readOwnedCanvas(user.clerkUserId, canvasId)) return { error: 'access' };
  if (!await reservePixelPlan(user.clerkUserId)) return { error: 'limit' };
}

function failure(error: unknown): Failure {
  if (error instanceof PixelRefusal) return { error: 'refused', reason: error.message };
  // Do not expose provider payloads or the user's script.
  console.warn('8-bit planning failed', error instanceof Error ? error.name : 'unknown');
  return { error: 'planning' };
}

// Free text planning. Nothing is generated or charged here.
export async function planPixelExplainerAction(canvasId: string, input: unknown) {
  const brief = pixelBriefSchema.safeParse(input);
  if (!brief.success) { await requireAppUser(); return { error: 'settings' } as Failure; }
  const denied = await guard(canvasId);
  if (denied) return denied;
  try { return { plan: await generatePixelPlan(brief.data) }; } catch (error) { return failure(error); }
}

export async function suggestPixelTopicsAction(canvasId: string, theme: unknown, language: unknown) {
  const lang = pixelBriefSchema.shape.language.safeParse(language);
  if (!lang.success || typeof theme !== 'string') { await requireAppUser(); return { error: 'settings' } as Failure; }
  const denied = await guard(canvasId);
  if (denied) return denied;
  try { return { ideas: await suggestPixelTopics(theme, lang.data) }; } catch (error) { return failure(error); }
}

// Recovers narration lengths a tab missed, for example after a single-node rerun.
export async function readPixelNarrationAction(canvasId: string, nodeIds: string[]): Promise<Record<string, CanvasMediaMeta>> {
  const user = await requireAppUser();
  if (typeof canvasId !== 'string' || !Array.isArray(nodeIds)) return {};
  const project = await readOwnedCanvas(user.clerkUserId, canvasId);
  if (!project) return {};
  const wanted = new Set(nodeIds.slice(0, 4));
  const nodes = await fillMissingMediaMeta(user.clerkUserId, canvasId,
    project.nodes.filter(n => wanted.has(n.id) && n.data.modelId === 'scro:tts'));
  return Object.fromEntries(nodes.flatMap(n => { const meta = currentMediaMeta(n); return meta ? [[n.id, meta]] : []; }));
}
