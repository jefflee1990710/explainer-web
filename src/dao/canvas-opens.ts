import { getDb } from '@/dao/mongo';

// One document per user keeps reads independent of project edits and revisions.
type CanvasOpens = { _id: string; opens: Record<string, Date> };

export async function canvasOpensCollection() {
  return (await getDb()).collection<CanvasOpens>('canvas_opens');
}
