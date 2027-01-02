import assert from "node:assert/strict";
import test from "node:test";
import { canvasIssue } from '../core/execution-issue';
import { ObjectId, type Collection, type Filter } from "mongodb";
import type { CanvasProject } from "@/model/canvas";
import { decodeScdl, encodeScdl } from '../core/scdl/codec';
import { validateScdlGraph } from '../core/scdl/validate';
import { encryptScdl, decryptScdl } from '../scdl-file';
import { createCanvasProject, listCanvasProjects, getCanvasProject, deleteCanvasProject, saveCanvasProject } from "./projects";

test('encrypted SCDL imports persist grouped nodes and coordinates together', async () => {
  const key = '42'.repeat(32);
  const xml = encodeScdl({
    nodes: [{ id: 'p', type: 'prompt', position: { x: -35, y: 120 }, data: { text: '你好' } }],
    edges: [],
    groups: [{ id: 'g', title: 'Story', color: 'lime', kind: 'explainer', memberIds: ['p'] }],
  });
  const graph = decodeScdl(decryptScdl(encryptScdl(xml, key), key));
  validateScdlGraph(graph, []);
  const inserted: CanvasProject[] = [];
  const projects = async () => ({ insertOne: async (doc: CanvasProject) => inserted.push(doc) }) as unknown as Collection<CanvasProject>;
  await createCanvasProject('owner', graph, { projects, owns: async () => false });
  assert.equal(inserted.length, 1);
  assert.equal(encodeScdl(inserted[0]), xml);
});

test('creation grants initial resources and rejects forged references before insert', async () => {
 const nodes: CanvasProject['nodes']=[{id:'voice',type:'model',position:{x:0,y:0},data:{modelId:'scro:tts',toolParams:{ttsVoiceId:'private-voice-id'}}}];
 const inserted: CanvasProject[]=[];
 const notified: CanvasProject[]=[];
 const projects=async()=>({insertOne:async(value:CanvasProject)=>{inserted.push(value);return {insertedId:value._id};}}) as unknown as Collection<CanvasProject>;
 const notifyCreated = async (project: CanvasProject) => { assert.equal(inserted.length, 1); notified.push(project); };
 await createCanvasProject('owner',{nodes},{projects,owns:async()=>true,notifyCreated});
 assert.deepEqual(notified, inserted);
 assert.deepEqual(inserted[0].resourceGrants,[{kind:'voice',id:'private-voice-id',ownerUserId:'owner'}]);
 await assert.rejects(createCanvasProject('outsider',{nodes},{projects,owns:async()=>false,notifyCreated}),/擁有者/);
 assert.equal(notified.length,1);
 assert.equal(inserted.length,1);
});
const id = new ObjectId();
const doc = { _id: id, clerkUserId: 'owner', editorUserIds: ['editor'], nodes: [], edges: [], title: 'Shared', viewport: { x: 0, y: 0, zoom: 1 }, createdAt: new Date(), updatedAt: new Date() } as CanvasProject;
const member = (filter: Filter<CanvasProject>) => assert.deepEqual(filter.$or, [{ clerkUserId: 'editor' }, { editorUserIds: 'editor' }]);
test('shared projects list and explicit lookup use accepted membership', async () => {
 const projects = async () => ({ find: (filter: Filter<CanvasProject>) => {member(filter); return {sort:()=>({toArray:async()=>[doc]})};}, findOne:async(filter:Filter<CanvasProject>)=>{member(filter);return doc;} }) as unknown as Collection<CanvasProject>;
 assert.equal((await listCanvasProjects('editor', {projects}))[0], doc);
 assert.equal(await getCanvasProject('editor', String(id), {projects}), doc);
});
test('authorized reload hydrates only matching failed-job receipts, never legacy claim markers', async () => {
 const jobId = new ObjectId('6b2ba2bf925a7bb64088be2c');
 const node = {id:'m',type:'model' as const,position:{x:0,y:0},data:{lastJobId:String(jobId),lastCostUsd:0.12,lastError:'timeout',status:'failed' as const}};
 const project = {...doc,nodes:[node]};
 const projects = async () => ({findOne:async()=>project}) as unknown as Collection<CanvasProject>;
 for (const [amount, jobNodeId, expected] of [[0, 'm', 'not_charged'], [0.12, 'm', 'refunded'], [undefined, 'm', 'refund_unconfirmed'], [0, 'other', 'refund_unconfirmed']] as const) {
   const jobs = async () => ({find:(filter: Record<string, unknown>)=>{
     assert.equal(filter.canvasId, id);
     assert.deepEqual(filter._id, {$in:[jobId]});
     return {toArray:async()=>[{_id:jobId,nodeId:jobNodeId,status:'failed',chargedUsd:0.12,refundedUsd:amount,refundedAt:new Date()}]};
   }}) as unknown as Collection<import('@/model/canvas').CanvasJob>;
   const loaded = await getCanvasProject('editor', String(id), {projects,jobs});
   assert.equal(canvasIssue(loaded!.nodes[0].data).billing, expected);
 }
});

test('missing canvas links never open or create an unrelated project', async () => {
 const projects = async () => ({ findOne: async () => null }) as unknown as Collection<CanvasProject>;
 assert.equal(await getCanvasProject('editor', String(id), {projects}), null);
 assert.equal(await getCanvasProject('editor', 'invalid', {projects}), null);
});
test('shared snapshot writes require delta save and cannot overwrite other editors', async () => {
 const projects=async()=>({findOne:async()=>doc,findOneAndUpdate:async()=>assert.fail('unsafe shared snapshot must not write')}) as unknown as Collection<CanvasProject>;
 assert.equal(await saveCanvasProject('editor',String(id),{nodes:[],edges:[]},{projects}),null);
});
test('editor title writes recheck membership and never overwrite personal viewport',async()=>{
 let written: Partial<CanvasProject> | undefined;
 const projects=async()=>({findOne:async(filter:Filter<CanvasProject>)=>{member(filter);return doc;},findOneAndUpdate:async(filter:Filter<CanvasProject>,update:{$set:Partial<CanvasProject>})=>{member(filter);written=update.$set;return {...doc,...update.$set};}}) as unknown as Collection<CanvasProject>;
 const result=await saveCanvasProject('editor',String(id),{title:'Renamed',viewport:{x:99,y:50,zoom:2}},{projects});
 assert.equal(result?.title,'Renamed');
 assert.equal(written?.viewport,undefined);
});
test('delete remains strictly owner-only', async()=>{
 const projects=async()=>({deleteOne:async(filter:Filter<CanvasProject>)=>{assert.equal(filter.clerkUserId,'editor');assert.equal(filter.$or,undefined);return {deletedCount:0};}}) as unknown as Collection<CanvasProject>;
 assert.deepEqual(await deleteCanvasProject('editor',String(id),{projects}),{deleted:false});
});

test('desktop save rejects a web change between loading and writing', async () => {
  const projects = async () => ({
    findOne: async () => ({...doc, editorUserIds: [], updatedAt: new Date(100)}),
    findOneAndUpdate: async () => assert.fail('stale desktop version must not write'),
  }) as unknown as Collection<CanvasProject>;
  assert.equal(await saveCanvasProject('owner', String(id), {nodes: [], edges: []}, {projects}, new Date(99)), null);
});
