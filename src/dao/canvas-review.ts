import { ObjectId, type ClientSession } from 'mongodb';
import type { ReviewAsset, ReviewState } from '@/model/canvas-review';
import { getDb } from './mongo';
import { canvasProjectsCollection } from './canvas';

type Link = ReviewAsset & { _id:ObjectId; owner:string; version:number; hash:string; expires:number;
  nodeId?:string; duration?:number; allowComments?:boolean; recent?:number[] };
async function reviews() {
  return (await getDb()).collection<ReviewState & {_id:string}>('canvasVersionReviews');
}
async function links() {
  return (await getDb()).collection<Link>('canvasClientReviews');
}
export async function readReview(id:string,version:number,session?:ClientSession):Promise<ReviewState> {
  return await (await reviews()).findOne({_id:`${id}:${version}`},{session,projection:{_id:0}}) ?? {version,revision:0,status:'draft',events:[]};
}
// Compare-and-set prevents a stale approval overwriting intervening feedback.
export async function writeReview(id:string,next:ReviewState,session?:ClientSession) {
  const result = await (await reviews()).updateOne({_id:`${id}:${next.version}`,revision:next.revision-1},{$set:next},{session,upsert:next.revision===1});
  if (!result.modifiedCount && !result.upsertedCount) throw new Error('Review changed');
}
export async function replaceReviewLink(id:string,owner:string,link:Omit<Link,'_id'|'owner'> | null) {
  const _id = new ObjectId(id);
  const col = await links();
  if (!link) return void await col.deleteOne({_id,owner});
  await col.replaceOne({_id},{owner,...link},{upsert:true});
}
// Write the capability in the same transaction as feedback to serialize rotation and quota.
export async function consumeReviewQuota(id:ObjectId,hash:string,recent:number[],session:ClientSession) {
  const result = await (await links()).updateOne({_id:id,hash,allowComments:true,expires:{$gt:Date.now()}},{$set:{recent}},{session});
  if (!result.matchedCount) throw new Error('Review unavailable');
}
export async function findReviewLink(hash:string,session?:ClientSession) {
  const link = await (await links()).findOne({hash,expires:{$gt:Date.now()}},{session});
  if (!link) return null;
  const project = await (await canvasProjectsCollection()).findOne({_id:link._id,clerkUserId:link.owner},{session,projection:{_id:1}});
  return project ? {state:await readReview(link._id.toHexString(),link.version,session),link} : null;
}
