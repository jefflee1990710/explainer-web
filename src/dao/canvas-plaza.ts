import { getDb } from '@/dao/mongo';
import type { CanvasPublication } from '@/model/canvas-plaza';

let indexed = false;
export async function plazaCollection() {
  const collection = (await getDb()).collection<CanvasPublication>('canvas_publications');
  if (!indexed) {
    await collection.createIndex({ version: -1 }, { unique: true });
    indexed = true;
  }
  return collection;
}
