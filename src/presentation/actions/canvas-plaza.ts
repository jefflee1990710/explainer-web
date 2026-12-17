'use server';

import type { PlazaInput } from '@/model/canvas-plaza';
import { requireAppUser } from '@/service/auth';
import { copyPublication, getPlazaEditor, listPlaza, plazaDetail, publishPlaza, readPublication, unpublishPlaza } from '@/service/canvas/sharing/plaza';

export async function plazaEditorAction(id: string) {
  return getPlazaEditor((await requireAppUser()).clerkUserId, id);
}

export async function publishPlazaAction(id: string, input: PlazaInput) {
  return publishPlaza((await requireAppUser()).clerkUserId, id, input);
}

export async function unpublishPlazaAction(id: string, version: string) {
  return unpublishPlaza((await requireAppUser()).clerkUserId, id, version);
}

export async function listPlazaAction(cursor?: string) {
  return listPlaza(cursor);
}

export async function readPlazaAction(id: string) {
  const post = await readPublication(id);
  return post && plazaDetail(post);
}

export async function copyPlazaAction(id: string, version: string) {
  const user = await requireAppUser();
  return copyPublication(user.clerkUserId, await readPublication(id), version);
}
