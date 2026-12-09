import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ObjectId } from 'mongodb';
import { loadPrivateCanvasPlanner } from './explainer-plan';
import type { CanvasProject } from '@/model/canvas';

it('allows owner and editor planners but denies outsiders', async () => {
 const canvas: CanvasProject = { _id:new ObjectId(), clerkUserId:'owner', editorUserIds:['editor'], title:'Shared', edges:[], viewport:{x:0,y:0,zoom:1}, createdAt:new Date(), updatedAt:new Date(), nodes:[{id:'n',type:'model',position:{x:0,y:0},data:{modelId:'scro:explainer',toolParams:{plannerMode:true}}}] };
 const deps = {projects:async()=>({findOne:async(filter:{ $or?: Array<{ clerkUserId?: string; editorUserIds?: string }> })=>filter.$or?.some((part)=>part.clerkUserId===canvas.clerkUserId || (part.editorUserIds !== undefined && canvas.editorUserIds?.includes(part.editorUserIds))) ? canvas : null})} as unknown as Parameters<typeof loadPrivateCanvasPlanner>[3];
 for (const uid of ['owner','editor']) assert.ok(await loadPrivateCanvasPlanner(uid,String(canvas._id),'n',deps));
 assert.equal(await loadPrivateCanvasPlanner('outsider',String(canvas._id),'n',deps),null);
});
