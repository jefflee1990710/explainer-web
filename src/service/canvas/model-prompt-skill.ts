import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';

// Only verified catalog IDs may select files. Never infer compatibility from a family name.
const guides = new Map([
  ['higgsfield:kling-video/v4.5-preview', 'kling-4-5-preview'],
  ['argolink:kling-4.5-preview', 'kling-4-5-preview'],
  ['openrouter:bytedance/seedance-2.5', 'seedance-2-5'],
  ['openrouter:bytedance-seed/seedream-5-5', 'seedream-5-5'],
  ['openrouter:alibaba/wan-3.0', 'wan-3-0'],
]);
const cache = new Map<string, string>();

export function modelPromptSkill(modelId: string) {
  const slug = guides.get(modelId);
  if (!slug) return;
  const cached = cache.get(slug);
  if (cached) return cached;
  const text = readFileSync(join(process.cwd(), '.cursor/skills', `${slug}-prompt`, 'SKILL.md'), 'utf8')
    .replace(/^---[\s\S]*?\n---\s*/, '').trim();
  cache.set(slug, text);
  return text;
}

// Use the actual consumer at submission, without storing guidance in the editable brief.
export function guidedWriterPrompt(prompt: string, writerId: string, nodes: readonly CanvasNode[], edges: readonly CanvasEdge[]) {
  if (!prompt.includes('Output only the final generation prompt in English')) return prompt;
  const targets = edges.filter(e => e.source === writerId && e.targetHandle === 'prompt');
  if (targets.length !== 1) return prompt;
  const target = nodes.find(n => n.id === targets[0].target);
  if (!target || target.data.toolParams?.promptEdited) return prompt;
  const guide = modelPromptSkill(target.data.modelId ?? '');
  if (!guide) return prompt;
  const inputs = edges.filter(e => e.target === target.id && e.targetHandle !== 'prompt').map(e => e.targetHandle);
  const duration = target.data.durationSeconds;
  const current = `Current target: ${target.data.modelId}${duration ? `, ${duration}s` : ''}. Connected media: ${inputs.join(', ') || 'none'}.`;
  return `${guide}\n\nProduction brief:\n${prompt}\n\n${current} These settings override stale model or input details in the brief. Apply the guide above only to this shot. Output only the final prompt without guide headings, examples or links.`;
}
