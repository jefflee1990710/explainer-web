import test from 'node:test';
import assert from 'node:assert/strict';
import { BSON, ObjectId, type ClientSession, type Collection } from 'mongodb';
import { historySnapshot } from './diff';
import { recordCanvasRevision, type RevisionRecord } from '@/dao/canvas-revisions';
import type { CanvasProject } from '@/model/canvas';

test('nested settings and tool parameters admit only declared scalar editable values', () => {
 const snapshot=historySnapshot({nodes:[{id:'n',type:'model',position:{x:1,y:2,unknown:'private'},data:{modelId:'unknown',text:{unexpected:'private'},toolParams:{unknown:'private'},settings:{vars:{topic:'visible',nested:{x:'private'},token:'private'},unknown:'private'}}}]});
 assert.ok(!JSON.stringify(snapshot).includes('private'));
 assert.ok(JSON.stringify(snapshot).includes('visible'));
});
test('oversized before and after revisions remain bounded without rejecting a valid canvas save', async () => {
 const project={_id:new ObjectId(),clerkUserId:'owner',title:'Canvas',nodes:[{id:'n',type:'prompt',position:{x:0,y:0},data:{text:'a'.repeat(9_000_000)}}],edges:[],viewport:{x:0,y:0,zoom:1},createdAt:new Date(),updatedAt:new Date()} as CanvasProject;
 const rows:RevisionRecord[]=[];
 const deps={projects:{updateOne:async()=>({matchedCount:1})},revisions:{insertOne:async(r:RevisionRecord)=>{assert.ok(BSON.calculateObjectSize(r)<16*1024*1024);rows.push(r);}}} as unknown as {projects:Collection<CanvasProject>;revisions:Collection<RevisionRecord>};
 const version=await recordCanvasRevision(project,{...project,nodes:[{...project.nodes[0],data:{text:'b'.repeat(9_000_000)}}]},'owner','manual',{inTransaction:()=>true} as ClientSession,deps);
 assert.equal(version,2);
 assert.equal(rows[1].detailsTruncated,true);
 assert.equal(rows[1].counts.changed,1);
});
