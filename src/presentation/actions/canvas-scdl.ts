'use server';

import { requireAppUser } from '@/service/auth';
import { getCanvasModelCatalog } from '@/service/canvas/catalog/model-catalog';
import { decodeScdl, encodeScdl } from '@/service/canvas/core/scdl/codec';
import { validateScdlGraph } from '@/service/canvas/core/scdl/validate';
import { decryptScdl, encryptScdl } from '@/service/canvas/scdl-file';
import { createCanvasProject } from '@/service/canvas/use-cases/projects';

// Keep both server action payloads below Vercel's request and response limits.
const maxBytes = 4_000_000;

export async function exportScdlAction(xml: string) {
  await requireAppUser();
  if (typeof xml !== 'string' || Buffer.byteLength(xml) > maxBytes) return null;
  const graph = decodeScdl(xml);
  validateScdlGraph(graph, await getCanvasModelCatalog());
  const file = encryptScdl(encodeScdl(graph));
  return file.length <= maxBytes ? new Uint8Array(file) : null;
}

export async function importScdlAction(file: File, folderId?: string) {
  const user = await requireAppUser();
  if (!(file instanceof File) || !/\.scdl$/i.test(file.name) || file.size > maxBytes) return null;
  const graph = decodeScdl(decryptScdl(Buffer.from(await file.arrayBuffer())));
  validateScdlGraph(graph, await getCanvasModelCatalog());
  // Authorize referenced resources and insert the complete graph in one write.
  const project = await createCanvasProject(user.clerkUserId, {
    ...graph, title: file.name.slice(0, -5), folderId,
  });
  return project._id.toHexString();
}
