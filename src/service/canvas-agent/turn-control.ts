import type { ClientSession, Collection } from 'mongodb';
import { getDb } from '@/dao/mongo';

type Turn = { _id: string; state: 'running' | 'stopped' | 'committed'; expiresAt: Date };
let index: Promise<string> | undefined;
async function turns() {
  const collection = (await getDb()).collection<Turn>('canvas_agent_turns');
  index ??= collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(error => { index = undefined; throw error; });
  await index;
  return collection;
}

export function turnKey(userId: string, canvasId: string, turnId: string) {
  if (typeof canvasId !== 'string' || !/^[a-f0-9]{24}$/i.test(canvasId) ||
      typeof turnId !== 'string' || !/^[a-zA-Z0-9_:-]{1,128}$/.test(turnId)) return null;
  return JSON.stringify([userId, canvasId.toLowerCase(), turnId]);
}

const expiresAt = () => new Date(Date.now() + 86_400_000);
const stopped = { ok: false, stopped: true, error: 'Stopped' } as const;
class TurnStopped extends Error {}
export type TurnControl = { signal: AbortSignal; commit: (session: ClientSession) => Promise<void> };

// A stop may arrive before the stream starts. Never overwrite a committed turn.
export async function stopTurn(_id: string, store?: Collection<Turn>) {
  const collection = store ?? await turns();
  try {
    await collection.updateOne({ _id, state: { $ne: 'committed' } },
      { $set: { state: 'stopped', expiresAt: expiresAt() } }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // A concurrent start or commit won the insert race.
    const result = await collection.updateOne({ _id, state: { $ne: 'committed' } }, { $set: { state: 'stopped' } });
    if (!result.matchedCount) return { ok: false as const, error: 'Turn already committed' };
  }
  return { ok: true as const };
}

export async function withTurnControl<T>(_id: string, run: (control: TurnControl) => Promise<T>, store?: Collection<Turn>) {
  const collection = store ?? await turns();
  try {
    await collection.insertOne({ _id, state: 'running', expiresAt: expiresAt() });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    if (await collection.findOne({ _id, state: 'stopped' })) return stopped;
    return { ok: false as const, error: 'Turn ID already used' };
  }
  const controller = new AbortController();
  let checking = false;
  const timer = setInterval(async () => {
    if (checking || controller.signal.aborted) return;
    checking = true;
    try {
      if (await collection.findOne({ _id, state: 'stopped' })) controller.abort(new TurnStopped());
    } catch { /* The transactional check below remains authoritative. */ }
    finally { checking = false; }
  }, 750);
  try {
    return await run({ signal: controller.signal, async commit(session) {
      // The write lock and the graph/history mutations share one transaction.
      controller.signal.throwIfAborted();
      const result = await collection.updateOne({ _id, state: 'running' }, { $set: { state: 'committed' } }, { session });
      if (!result.matchedCount) throw new TurnStopped();
    } });
  } catch (error) {
    if (controller.signal.aborted || error instanceof TurnStopped || await collection.findOne({ _id, state: 'stopped' })) return stopped;
    throw error;
  } finally {
    clearInterval(timer);
    // Only failed, uncommitted requests can retry with the same ID.
    await collection.deleteOne({ _id, state: 'running' }).catch(() => undefined);
  }
}
