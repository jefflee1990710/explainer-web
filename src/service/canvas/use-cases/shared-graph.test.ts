import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId, type Collection, type Filter } from "mongodb";
import type { CanvasProject } from "@/model/canvas";
import { commitGraphEdit } from "./graph-edit";
import { graphDelta } from "@/service/canvas-agent/reconcile";

// A removed editor must fail the mutation's predicate even after a successful read.
test("editor graph CAS rechecks membership and preserves a concurrent graph", async () => {
  const id = new ObjectId();
  let reads = 0;
  const doc = { _id: id, clerkUserId: "owner", editorUserIds: ["editor"], nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 1 }, title: "Shared", updatedAt: new Date(), createdAt: new Date() } as CanvasProject;
  const member = (filter: Filter<CanvasProject>) => {
    assert.deepEqual(filter.$or, [{ clerkUserId: "editor" }, { editorUserIds: "editor" }]);
    return true;
  };
  const projects = async () => ({
    findOne: async (filter: Filter<CanvasProject>) => { member(filter); return ++reads === 1 ? doc : null; },
    findOneAndUpdate: async (filter: Filter<CanvasProject>) => {
      member(filter);
      assert.equal(filter.nodes, doc.nodes);
      assert.equal(filter.edges, doc.edges);
      return null; // Revocation wins the compare-and-swap.
    },
  }) as unknown as Collection<CanvasProject>;
  const after = { ...doc, nodes: [{ id: "n", type: "prompt" as const, position: { x: 0, y: 0 }, data: { text: "hello" } }] };
  assert.equal(await commitGraphEdit("editor", String(id), { delta: graphDelta(doc, after) }, undefined, { projects }), null);
  assert.deepEqual(doc.nodes, []);
});
test('shared graph edits cannot forge execution state even across model changes', async () => {
 const node = {id:'job-node',type:'model' as const,position:{x:0,y:0},data:{modelId:'old',status:'running' as const,lastJobId:'123456789012345678901234'}};
 const doc = {_id:new ObjectId(),clerkUserId:'owner',editorUserIds:['editor'],nodes:[node],edges:[],groups:[],updatedAt:new Date()} as unknown as CanvasProject;
 const forged = {...node,data:{modelId:'new',status:'idle' as const,lastJobId:'ffffffffffffffffffffffff',outputClearedAt:'2099-01-01'}};
 const projects=async()=>({findOne:async()=>doc,findOneAndUpdate:async(_filter:unknown,update:{ $set: Partial<CanvasProject> })=>({...doc,...update.$set})}) as unknown as Collection<CanvasProject>;
 const result=await commitGraphEdit('editor',String(doc._id),{delta:graphDelta(doc,{...doc,nodes:[forged]})},undefined,{projects});
 assert.equal(result?.project.nodes[0].data.status,'running');
 assert.equal(result?.project.nodes[0].data.lastJobId,node.data.lastJobId);
 assert.equal(result?.project.nodes[0].data.outputClearedAt,undefined);
 const removed=await commitGraphEdit('editor',String(doc._id),{delta:graphDelta(doc,{...doc,nodes:[]})},undefined,{projects});
 assert.equal(removed?.project.nodes[0].data.lastJobId,node.data.lastJobId);
 const inserted={...forged,id:'new-node'};
 const created=await commitGraphEdit('editor',String(doc._id),{delta:graphDelta(doc,{...doc,nodes:[node,inserted]})},undefined,{projects});
 assert.equal(created?.project.nodes.find((item)=>item.id==='new-node')?.data.lastJobId,undefined);
});

test('editor cannot undo another user private assistant turn', async () => {
 const doc = { _id: new ObjectId(), clerkUserId: 'owner', editorUserIds: ['editor'], nodes: [], edges: [], groups: [], agentUndo: {messageId:'private-turn', delta: {nodes:[],edges:[],groups:[]}}, updatedAt:new Date() } as unknown as CanvasProject;
 const projects=async()=>({findOne:async()=>doc,findOneAndUpdate:async()=>assert.fail('private undo cannot mutate graph')}) as unknown as Collection<CanvasProject>;
 assert.equal(await commitGraphEdit('editor',String(doc._id),{undoId:'private-turn'},undefined,{projects}),null);
});
