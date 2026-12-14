"use server";

import { ObjectId } from "mongodb";
import { z } from "zod";
import { canvasProjectsCollection } from "@/dao/canvas";
import { brandKitsCollection } from "@/dao/canvas-brand-kits";
import { brandSchema, type Brand } from "@/model/canvas-brand";
import { requireAppUser } from "@/service/auth";
import { brandScope, prepareBrand } from "@/service/canvas/brand-kits";
import { canvasMemberFilter } from "@/service/canvas/sharing/access";

// Only a null canvas selects private storage. Never accept a client-supplied user ID.
async function access(canvas: string | null) {
  const uid = (await requireAppUser()).clerkUserId;
  const id = z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .nullable()
    .parse(canvas);
  const project =
    id === null
      ? null
      : await (
          await canvasProjectsCollection()
        ).findOne(
          { _id: new ObjectId(id), ...canvasMemberFilter(uid) },
          { projection: { clerkUserId: 1, editorUserIds: 1 } },
        );
  return {
    scope: brandScope(uid, id, project),
    collection: await brandKitsCollection(),
  };
}
function key(scope: string, input: string) {
  const name = z.string().trim().min(1).max(64).parse(input);
  return { _id: JSON.stringify([scope, name]), scope, name };
}
export async function listBrandKits(canvas: string | null) {
  const { scope, collection } = await access(canvas);
  const items = await collection
    .find({ scope }, { projection: { name: 1 } })
    .sort({ updatedAt: -1 })
    .toArray();
  return items.map((item) => item.name);
}
export async function loadBrandKit(canvas: string | null, name: string) {
  const { scope, collection } = await access(canvas);
  const item = await collection.findOne(key(scope, name));
  return brandSchema.parse(item?.kit);
}
export async function saveBrandKit(
  canvas: string | null,
  name: string,
  input: Brand,
  includeLogo: boolean,
) {
  const { scope, collection } = await access(canvas);
  const filter = key(scope, name);
  const kit = await prepareBrand(input, includeLogo);
  await collection.updateOne(
    filter,
    { $set: { kit, updatedAt: new Date() } },
    { upsert: true },
  );
}
export async function deleteBrandKit(canvas: string | null, name: string) {
  const { scope, collection } = await access(canvas);
  await collection.deleteOne(key(scope, name));
}
