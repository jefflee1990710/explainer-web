'use server';

import { requireAppUser } from '@/service/auth';
import { suggestPlaza } from '@/service/canvas/sharing/plaza-ai';

// Return an editable draft without changing the saved canvas or publishing it.
export async function suggestPlazaAction(id: string, isZh: boolean): Promise<{ title: string; description: string }> {
  const user = await requireAppUser();
  return suggestPlaza(user.clerkUserId, id, isZh);
}
