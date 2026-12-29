import { ObjectId } from 'mongodb';
import { getDb } from './mongo';
import type { CanvasChatMessage } from '@/model/canvas-conversation';

type Record = Omit<CanvasChatMessage, 'id' | 'createdAt' | 'mine'> & {
  _id: ObjectId;
  canvasId: ObjectId;
  userId: string;
  createdAt: Date;
};
let index: Promise<string> | undefined;
async function collection() {
  const col = (await getDb()).collection<Record>('canvasCollabMessages');
  index ??= col.createIndex({ canvasId: 1, _id: -1 }).catch((error) => {
    index = undefined;
    throw error;
  });
  await index;
  return col;
}
// Only presentation fields leave the server; previous pages use the oldest message ID.
export async function readChatPage(
  canvasId: string,
  viewer: string,
  before?: string,
): Promise<CanvasChatMessage[]> {
  const rows = await (
    await collection()
  )
    .find({ canvasId: new ObjectId(canvasId), ...(before ? { _id: { $lt: new ObjectId(before) } } : {}) })
    .sort({ _id: -1 })
    .limit(50)
    .toArray();
  return rows
    .reverse()
    .map(({ _id, userId, name, avatarUrl, text, createdAt }) => ({
      mine: userId === viewer,
      id: _id.toHexString(),
      name,
      avatarUrl,
      text,
      createdAt: createdAt.toISOString(),
    }));
}
// Count other members' messages without loading private message bodies into notifications.
export async function chatUnreadSnapshot(canvasId: string, userId: string, after?: string) {
  const col = await collection();
  const filter = { canvasId: new ObjectId(canvasId), userId: { $ne: userId } };
  const last = await col.findOne(filter, { sort: { _id: -1 }, projection: { _id: 1 } });
  const latest = last?._id.toHexString() ?? null;
  const count =
    last && after ? await col.countDocuments({ ...filter, _id: { $gt: new ObjectId(after), $lte: last._id } }) : 0;
  return { latest, count };
}
export async function insertChatMessage(
  canvasId: string,
  userId: string,
  profile: { name: string; avatarUrl?: string },
  text: string,
) {
  await (
    await collection()
  ).insertOne({
    _id: new ObjectId(),
    canvasId: new ObjectId(canvasId),
    userId,
    ...profile,
    text,
    createdAt: new Date(),
  });
}
