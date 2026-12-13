import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId, type ClientSession, type Collection } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { recordCanvasRevision, type RevisionRecord } from '@/dao/canvas-revisions';
import { listCanvasRevisions, getCanvasRevision } from './read';
const project={_id:new ObjectId(),clerkUserId:'owner',title:'Old',nodes:[],edges:[],viewport:{x:0,y:0,zoom:1},createdAt:new Date(),updatedAt:new Date()} satisfies CanvasProject;
const session={inTransaction:()=>true} as ClientSession;
test('revision writes share the transaction, baseline once, ordered version and no-op exclusion',async()=>{
 const rows:RevisionRecord[]=[];const updates:unknown[]=[];
 const deps={revisions:{insertOne:async(r:RevisionRecord,o:{session:ClientSession})=>{assert.equal(o.session,session);rows.push(r);}},projects:{updateOne:async(f:unknown,u:unknown,o:{session:ClientSession})=>{assert.equal(o.session,session);updates.push([f,u]);return {matchedCount:1};}}} as unknown as {projects:Collection<CanvasProject>;revisions:Collection<RevisionRecord>};
 await recordCanvasRevision(project,{...project,title:'New'},'owner','manual',session,deps);
 assert.deepEqual(rows.map(r=>r.version),[1,2]);assert.equal(rows[1]._id,`${project._id}:2`);assert.equal(rows[1].changes[0].before,'Old');
 await recordCanvasRevision({...project,historyVersion:2} as CanvasProject,{...project,title:'Again'},'owner','manual',session,deps);
 assert.deepEqual(rows.map(r=>r.version),[1,2,3]);
 await recordCanvasRevision(project,{...project,viewport:{x:100,y:0,zoom:1}},'owner','manual',session,deps);
 assert.equal(rows.length,3);assert.equal(updates.length,2);
 await assert.rejects(recordCanvasRevision(project,project,'owner','manual',{inTransaction:()=>false} as ClientSession,deps),/transaction/);
});
test('history version CAS failure aborts its enclosing transaction',async()=>{
 const deps={revisions:{insertOne:async()=>{}},projects:{updateOne:async()=>({matchedCount:0})}} as unknown as {projects:Collection<CanvasProject>;revisions:Collection<RevisionRecord>};
 await assert.rejects(recordCanvasRevision(project,{...project,title:'New'},'owner','manual',session,deps),/version conflict/);
});
test('history checks membership before reading and again before returning; summaries omit changes',async()=>{
 let permitted=true,reads=0;const rows=Array.from({length:21},(_,i)=>({version:22-i,createdAt:new Date(),actor:'owner',source:'manual',counts:{added:0,changed:1,removed:0},changes:[{before:'private'}]}));
 const deps={projects:async()=>({findOne:async(filter:Record<string,unknown>)=>{assert.ok(filter.$or);return permitted?project:null;}}),revisions:async()=>({find:()=>{reads++;return {sort:()=>({limit:(n:number)=>{assert.equal(n,21);return {toArray:async()=>rows};}})};},findOne:async()=>{permitted=false;return rows[0];}})} as unknown as NonNullable<Parameters<typeof listCanvasRevisions>[3]>;
 Object.assign(deps,{users:async()=>({find:(_filter:unknown,options:unknown)=>{assert.deepEqual(options,{projection:{_id:0,clerkUserId:1,name:1}});return {toArray:async()=>[{clerkUserId:'owner',name:'Alex',email:'private@example.com'}]};}})});
 const page=await listCanvasRevisions('owner',String(project._id),undefined,deps);assert.equal(page.revisions[0].actor,'Alex');assert.ok(!JSON.stringify(page).includes('private@example.com'));assert.equal(page.revisions.length,20);assert.equal(page.nextBefore,3);assert.ok(!('changes' in page.revisions[0]));
 await assert.rejects(getCanvasRevision('owner',String(project._id),22,deps),/not found/);
 await assert.rejects(listCanvasRevisions('owner',String(project._id),undefined,deps),/not found/);assert.equal(reads,1);
});
