import { z } from 'zod';
import { findResourceRows, mediaKinds } from '@/dao/canvas-resources';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';

const pageSize = 24;
const resourceRequest = z.object({
  kind: z.enum(['all', ...mediaKinds]),
  query: z.string().trim().max(200).regex(/^[^\0]*$/),
  cursor: z.object({ updatedAt: z.string().datetime(), id: z.string().regex(/^[a-f\d]{24}$/i) }).optional(),
});
export type ResourceRequest = z.infer<typeof resourceRequest>;

export async function listCanvasResources(clerkUserId: string, input: ResourceRequest, findRows = findResourceRows) {
  const request = resourceRequest.parse(input);
  const query = request.query.toLowerCase();
  const matchingModelIds = query ? STATIC_CANVAS_MODELS.filter(model => model.name.toLowerCase().includes(query)).map(model => model.id) : [];
  const rows = await findRows(clerkUserId, { ...request, matchingModelIds }, pageSize + 1);
  const items = rows.slice(0, pageSize).map(row => {
    const model = findCanvasModel(row.modelId)?.name ?? row.modelId;
    return {
      id: row._id.toHexString(), updatedAt: row.updatedAt.toISOString(),
      kind: row.outputKind, url: row.outputUrl, model, title: row.prompt.trim() || model,
    };
  });
  const last = items.at(-1);
  return { items, nextCursor: rows.length > pageSize && last ? { updatedAt: last.updatedAt, id: last.id } : undefined };
}
