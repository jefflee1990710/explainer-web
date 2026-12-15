import { getDb } from '@/dao/mongo';

// Persist ownership independently of characters so uploaded canvas voices can be shared safely.
export type CanvasVoice = {
  clerkUserId: string;
  elevenVoiceId: string;
  name: string;
  createdAt: Date;
};

export async function canvasVoicesCollection() {
  return (await getDb()).collection<CanvasVoice>('canvas_voices');
}
