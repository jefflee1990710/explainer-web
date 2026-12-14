'use server';

import { createHash, randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { canvasProjectsCollection } from '@/dao/canvas';
import { consumeReviewQuota, findReviewLink, readReview, replaceReviewLink, writeReview } from '@/dao/canvas-review';
import type { ReviewAction, ReviewPanelData } from '@/model/canvas-review';
import { requireAppUser } from '@/service/auth';
import { previewCanvasRevision } from '@/service/canvas/history/restore';
import { canvasMemberFilter, canvasRole } from '@/service/canvas/sharing/access';
import { applyReview, changeOutputLock, clientCommentSchema, clientFeedback, matchesLiveOutput, isVideo, publicReview, reviewTarget } from '@/service/canvas/review';
import { withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import type { OutputLockAction } from '@/model/canvas-review';

const digest = (token:string) => createHash('sha256').update(token).digest('hex');
async function member(id:string) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) throw new Error('Invalid canvas');
  const user = await requireAppUser();
  const uid = user.clerkUserId;
  const project = await (await canvasProjectsCollection()).findOne({_id:new ObjectId(id),...canvasMemberFilter(uid)},{projection:{clerkUserId:1,editorUserIds:1}});
  const role = canvasRole(project,uid);
  if (!role) throw new Error('Canvas unavailable');
  return {uid,role,name:user.name?.trim().slice(0,80) || role};
}
async function snapshot(id:string,version:number) {
  if (!Number.isSafeInteger(version) || version<1) throw new Error('Invalid version');
  const actor = await member(id);
  const result = await previewCanvasRevision(actor.uid,id,version);
  if (!result.ok) throw new Error('Version unavailable');
  return {actor,nodes:result.view.nodes};
}
export async function loadReviewAction(id:string,version:number):Promise<ReviewPanelData> {
  const {actor,nodes} = await snapshot(id,version);
  const state = await readReview(id,version);
  const project = await (await canvasProjectsCollection()).findOne({_id:new ObjectId(id),...canvasMemberFilter(actor.uid)},
    {projection:{outputLocks:1,'nodes.id':1,'nodes.type':1,'nodes.data.outputUrl':1,'nodes.data.outputKind':1,'nodes.data.status':1}});
  if (!project) throw new Error('Canvas unavailable');
  const live = new Map(project.nodes.map(n=>[n.id,n]));
  const lockableIds = nodes.filter(n=>matchesLiveOutput(live.get(n.id),n)).map(n=>n.id);
  return {...state,owner:actor.role==='owner',outputLocks:project.outputLocks ?? [],lockableIds,
    nodes:nodes.map(n=>({id:n.id,label:n.label,video:isVideo(n),asset:reviewTarget(n)}))};
}

// Unlock remains available even if older history is no longer reconstructible.
export async function setReviewLockAction(id:string,version:number,revision:number,input:OutputLockAction) {
  if (!Number.isSafeInteger(version) || version<1) throw new Error('Invalid version');
  const actor = await member(id);
  if (actor.role!=='owner') throw new Error('Owner required');
  const reviewed = input.type==='lock' ? (await snapshot(id,version)).nodes.find(n=>n.id===input.nodeId) : undefined;
  const projects = await canvasProjectsCollection();
  const filter = {_id:new ObjectId(id),clerkUserId:actor.uid};
  return withCanvasHistoryTransaction(async session=>{
    const project = await projects.findOne(filter,{session});
    const state = await readReview(id,version,session);
    if (!project || state.revision!==revision) throw new Error('Review changed');
    const next = changeOutputLock(project,state,actor,input,reviewed);
    const result = await projects.updateOne(filter,{$set:{outputLocks:next.outputLocks}},{session});
    if (!result.matchedCount) throw new Error('Canvas unavailable');
    await writeReview(id,next.review,session);
    return next;
  });
}

export async function loadLockRevisionAction(id:string,version:number) {
  const actor = await member(id);
  if (actor.role!=='owner' || !Number.isSafeInteger(version) || version<1) throw new Error('Invalid version');
  return (await readReview(id,version)).revision;
}
export async function updateReviewAction(id:string,version:number,revision:number,input:ReviewAction) {
  const {actor,nodes} = await snapshot(id,version);
  const state = await readReview(id,version);
  if (state.revision!==revision) throw new Error('Review changed');
  const next = applyReview(state,actor,input,nodes);
  await writeReview(id,next);
  return next;
}
export async function issueReviewLinkAction(id:string,version:number,nodeId:string,allowComments=false) {
  const {actor,nodes} = await snapshot(id,version);
  const node = nodes.find(n=>n.id===nodeId);
  const asset = node && reviewTarget(node);
  if (actor.role!=='owner' || !asset) throw new Error('Sharing unavailable');
  const token = randomBytes(32).toString('hex');
  const meta = node.data?.outputMeta;
  const duration = (meta?.url===asset.url ? meta.durationSec : undefined) ?? node.data?.durationSeconds;
  await replaceReviewLink(id,actor.uid,{...asset,version,hash:digest(token),expires:Date.now()+7*86400000,
    ...(allowComments===true ? {nodeId,allowComments:true,...(duration!=null ? {duration} : {})} : {})});
  return token;
}
export async function revokeReviewLinkAction(id:string) {
  const actor = await member(id);
  if (actor.role!=='owner') throw new Error('Sharing unavailable');
  await replaceReviewLink(id,actor.uid,null);
}
// Public capability grants no member operations. Only the digest is persisted.
export async function viewClientReviewAction(token:string) {
  if (typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const record = await findReviewLink(digest(token));
  return record ? publicReview({...record.state,link:record.link},Date.now()) : null;
}

// Never return the review document or distinguish private project states.
export async function commentClientReviewAction(token:string,input:unknown) {
  if (typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token) || !clientCommentSchema.safeParse(input).success) return false;
  const hash = digest(token);
  try {
    return await withCanvasHistoryTransaction(async session=>{
      const record = await findReviewLink(hash,session);
      if (!record) return false;
      const {state,link} = record;
      const {recent,review} = clientFeedback(state,link,input,Date.now());
      await consumeReviewQuota(link._id,hash,recent,session);
      await writeReview(link._id.toHexString(),review,session);
      return true;
    });
  } catch { return false; }
}
