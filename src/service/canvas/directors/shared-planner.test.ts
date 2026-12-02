import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId, type Collection, type Filter } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { loadPrivateCanvasPlanner } from './explainer-plan';

test('planner backing reads reject even the owner while editors can alter the graph',async()=>{
 let checked=false;
 const projects=async()=>({findOne:async(filter:Filter<CanvasProject>)=>{
   checked=true; assert.equal(filter.clerkUserId,'owner');
   assert.deepEqual(filter.$or,[{editorUserIds:{$exists:false}},{editorUserIds:{$size:0}}]);
   return null;
 }}) as unknown as Collection<CanvasProject>;
 assert.equal(await loadPrivateCanvasPlanner('owner',String(new ObjectId()),'planner',{projects}),null);
 assert.equal(checked,true);
});
