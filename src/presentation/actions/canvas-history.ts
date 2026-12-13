'use server';
import { requireAppUser } from '@/service/auth';
import { getCanvasRevision, listCanvasRevisions } from '@/service/canvas/history/read';
export async function listCanvasRevisionsAction(canvasId:string,before?:number) {
 const user=await requireAppUser();
 return listCanvasRevisions(user.clerkUserId,canvasId,before);
}
export async function getCanvasRevisionAction(canvasId:string,version:number) {
 const user=await requireAppUser();
 return getCanvasRevision(user.clerkUserId,canvasId,version);
}
