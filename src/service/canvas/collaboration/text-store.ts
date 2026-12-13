import { updateCanvasWithHistory } from '@/dao/canvas-revisions';
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb, getClientPromise } from "@/dao/mongo";
import type { CanvasProject } from "@/model/canvas";
import type { CollaborativeField, CollaborativeTextSnapshot } from "@/model/canvas-collaboration";
import { createTextState, mergeTextState } from "@/service/canvas/core/collaborative-text-state";

type TextRecord = CollaborativeTextSnapshot & { _id: string };

// The transaction serializes text updates with membership changes and graph CAS.
// A stale graph projection invalidates the generation rather than resurrecting it.
export async function transactCanvasText(input: {
  userId: string; canvasId: string; nodeId: string; field: CollaborativeField;
  update?: { generation: string; bytes: Uint8Array };
}): Promise<CollaborativeTextSnapshot> {
  if (!ObjectId.isValid(input.canvasId)) throw new Error("forbidden");
  const client = await getClientPromise();
  const db = await getDb();
  return client.withSession(async (session) => session.withTransaction(async () => {
    const projects = db.collection<CanvasProject>("canvas_projects");
    const filter = { _id: new ObjectId(input.canvasId), $or: [{ clerkUserId: input.userId }, { editorUserIds: input.userId }] };
    const project = await projects.findOne(filter, { session });
    if (!project) throw new Error("forbidden");
    const index = project.nodes.findIndex((node) => node.id === input.nodeId);
    if (index < 0) throw new Error("node_missing");
    const node = project.nodes[index];
    if (node.data.status === "queued" || node.data.status === "running") throw new Error("node_busy");
    const value = node.data[input.field] ?? "";
    const records = db.collection<TextRecord>("canvas_collaborative_text");
    const id = JSON.stringify([input.canvasId, input.nodeId, input.field]);
    let record = await records.findOne({ _id: id }, { session });
    if (!record || record.value !== value) {
      record = { _id: id, generation: randomUUID(), state: Buffer.from(createTextState(value)).toString("base64"), value };
      if (input.update) throw new Error("text_generation_changed");
    }
    if (input.update) {
      if (input.update.generation !== record.generation) throw new Error("text_generation_changed");
      const merged = mergeTextState(Buffer.from(record.state, "base64"), input.update.bytes);
      record = { ...record, state: Buffer.from(merged.state).toString("base64"), value: merged.value };
    }
    await updateCanvasWithHistory(filter, { $set: {
      [`nodes.${index}.data.${input.field}`]: record.value,
      updatedAt: new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1)),
    } }, input.userId, 'collaboration', session);
    await records.replaceOne({ _id: id }, record, { upsert: true, session });
    return { generation: record.generation, state: record.state, value: record.value };
  }));
}
