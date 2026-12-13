import { ObjectId } from 'mongodb';
import { canvasProjectsCollection } from '@/dao/canvas';
import { canvasRevisionsCollection } from '@/dao/canvas-revisions';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import type { CanvasRevisionDetail, CanvasRevisionPage, CanvasRevisionSummary } from '@/model/canvas-history';
import { usersCollection } from '@/dao/users';
const defaults={projects:canvasProjectsCollection,revisions:canvasRevisionsCollection,users:usersCollection};
async function actorNames(actors:string[],deps:typeof defaults) {
 const users=await (await deps.users()).find({clerkUserId:{$in:[...new Set(actors.filter(Boolean))]}},{projection:{_id:0,clerkUserId:1,name:1}}).toArray();
 return new Map(users.map(user=>[user.clerkUserId,typeof user.name==='string' && !user.name.includes('@') ? user.name.trim().slice(0,80) : '']));
}
async function member(userId:string,canvasId:string,deps:typeof defaults) {
 if(!ObjectId.isValid(canvasId)) throw new Error('Canvas not found');
 const project=await (await deps.projects()).findOne({_id:new ObjectId(canvasId),...canvasMemberFilter(userId)},{projection:{historyVersion:1,updatedAt:1}});
 if(!project) throw new Error('Canvas not found');
 return project;
}
const summary=(r:Omit<CanvasRevisionSummary,'createdAt'> & {createdAt:Date}):CanvasRevisionSummary=>({version:r.version,createdAt:r.createdAt.toISOString(),actor:r.actor,source:r.source,counts:r.counts});
export async function listCanvasRevisions(userId:string,canvasId:string,before?:number,deps=defaults):Promise<CanvasRevisionPage> {
 if(before!==undefined && (!Number.isSafeInteger(before)||before<1)) throw new Error('Invalid cursor');
 const project=await member(userId,canvasId,deps);
 const currentVersion=(project as typeof project & {historyVersion?:number}).historyVersion ?? 1;
 const rows=await (await deps.revisions()).find({canvasId:new ObjectId(canvasId),...(before?{version:{$lt:before}}:{})},{projection:{_id:0,version:1,createdAt:1,actor:1,source:1,counts:1}}).sort({version:-1}).limit(21).toArray();
 const names=await actorNames(rows.slice(0,20).map(row=>row.actor),deps);
 await member(userId,canvasId,deps);
 const revisions=rows.slice(0,20).map(row=>({...summary(row),actor:names.get(row.actor) ?? ''}));
 if(!rows.length && !before && currentVersion===1) revisions.push({version:1,createdAt:project.updatedAt.toISOString(),actor:'',source:'baseline',counts:{added:0,changed:0,removed:0}});
 return {revisions,nextBefore:rows.length>20?revisions.at(-1)!.version:null,currentVersion};
}
export async function getCanvasRevision(userId:string,canvasId:string,version:number,deps=defaults):Promise<CanvasRevisionDetail> {
 if(!Number.isSafeInteger(version)||version<1) throw new Error('Invalid version');
 const project=await member(userId,canvasId,deps);
 const row=await (await deps.revisions()).findOne({_id:`${canvasId}:${version}`,canvasId:new ObjectId(canvasId)},{projection:{_id:0,version:1,createdAt:1,actor:1,source:1,counts:1,changes:1,detailsTruncated:1}});
 const names=row ? await actorNames([row.actor],deps) : new Map<string,string>();
 await member(userId,canvasId,deps);
 if(!row && version===1) return {version:1,createdAt:project.updatedAt.toISOString(),actor:'',source:'baseline',counts:{added:0,changed:0,removed:0},changes:[]};
 if(!row) throw new Error('Version not found');
 return {...summary(row),actor:names.get(row.actor) ?? '',changes:row.changes,...(row.detailsTruncated?{detailsTruncated:true}:{})};
}
