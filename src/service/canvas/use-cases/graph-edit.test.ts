import assert from "node:assert/strict";
import test from "node:test";
import { BSON, ObjectId, type Collection } from "mongodb";
import { graphDelta } from "@/service/canvas-agent/reconcile";
import type { CanvasProject } from "@/model/canvas";
import { encodeScdl } from '@/service/canvas/core/scdl/codec';
import { commitGraphEdit, editorGraphSchema } from "./graph-edit";

// BSON can leave unset optional generation settings as null in legacy canvases.
test("editor saves legacy null settings without persisting them again", async () => {
  const id = new ObjectId();
  const raw = {
    nodes: [{
      id: "sequence", type: "model", position: { x: 0, y: 0 },
      data: { modelId: "ffmpeg:sequence", aspectRatio: null, resolution: null, durationSeconds: null },
    }],
    edges: [], groups: [],
  };
  const parsed = editorGraphSchema.parse(raw);
  for (const key of ["aspectRatio", "resolution", "durationSeconds"]) {
    assert.equal(Object.hasOwn(parsed.nodes[0].data, key), false);
  }
  assert.equal(raw.nodes[0].data.aspectRatio, null, "parsing must not mutate the input");
  let doc = {
    ...raw, _id: id, clerkUserId: "owner", title: "Legacy",
    createdAt: new Date(), updatedAt: new Date(), viewport: { x: 0, y: 0, zoom: 1 },
  } as unknown as CanvasProject;
  const col = {
    findOne: async () => doc,
    findOneAndUpdate: async (_filter: unknown, update: { $set: Partial<CanvasProject> }) => {
      doc = BSON.deserialize(BSON.serialize({ ...doc, ...update.$set })) as CanvasProject;
      return doc;
    },
  } as unknown as Collection<CanvasProject>;
  const result = await commitGraphEdit("owner", String(id), {
    delta: graphDelta(parsed, parsed), viewport: { x: 10, y: 20, zoom: 1 },
  }, undefined, { projects: async () => col });
  assert.equal(result?.applied, true);
  assert.equal(doc.nodes[0].data.modelId, "ffmpeg:sequence");
  for (const key of ["aspectRatio", "resolution", "durationSeconds"]) {
    assert.equal(Object.hasOwn(doc.nodes[0].data, key), false);
  }
  assert.deepEqual(doc.viewport, { x: 10, y: 20, zoom: 1 });
});

test("editor still validates non-null generation settings", () => {
  const graph = (data: object) => ({
    nodes: [{ id: "model", type: "model", position: { x: 0, y: 0 }, data }], edges: [],
  });
  for (const data of [{ aspectRatio: "invalid" }, { resolution: "invalid" }, { durationSeconds: 0 }, { durationSeconds: "5" }]) {
    assert.equal(editorGraphSchema.safeParse(graph(data)).success, false);
  }
  const data = { aspectRatio: "16:9", resolution: "1080p", durationSeconds: 5 };
  assert.deepEqual(editorGraphSchema.parse(graph(data)).nodes[0].data, data);
});

test('stale SCDL cannot add a second edge to an occupied single input',async()=>{
 const id=new ObjectId(),nodes:CanvasProject['nodes']=['a','b','tts'].map(k=>({id:k,type:k==='tts'?'model':'prompt',position:{x:0,y:0},data:k==='tts'?{modelId:'scro:tts'}:{text:k}}));
 const original={nodes,edges:[],groups:[]};const edge=(source:string)=>({id:source,source,sourceHandle:'output',target:'tts',targetHandle:'prompt'});
 const doc={...original,edges:[edge('a')],_id:id};const col={findOne:async()=>doc,findOneAndUpdate:async()=>assert.fail('must not write stale XML')};
 const r=await commitGraphEdit('owner',String(id),{scdlBase:encodeScdl(original),delta:graphDelta(original,{...original,edges:[edge('b')]})},undefined,{projects:async()=>col as unknown as Collection<CanvasProject>});assert.equal(r?.applied,false);assert.equal(doc.edges.length,1);
});

test("CAS retry merges the latest document, persists a BSON-safe inverse, and consumes it once", async () => {
  const id = new ObjectId();
  let doc: CanvasProject = {
    _id: id,
    clerkUserId: "owner",
    title: "Canvas",
    createdAt: new Date(),
    updatedAt: new Date(),
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: [],
    groups: [],
  };
  let writes = 0;
  const deps = {
    projects: async () =>
      ({
        findOne: async () => doc,
        findOneAndUpdate: async (
          filter: Partial<CanvasProject>,
          update: {
            $set: Partial<CanvasProject>;
            $unset?: { agentUndo?: string };
          },
        ) => {
          assert.deepEqual((filter as import('mongodb').Filter<CanvasProject>).$or, [{ clerkUserId: 'owner' }, { editorUserIds: 'owner' }]);
          assert.ok(filter.updatedAt);
          assert.ok(filter.nodes);
          assert.ok(filter.edges);
          if (++writes === 1) {
            doc = {
              ...doc,
              nodes: [
                {
                  id: "later",
                  type: "prompt",
                  position: { x: 1, y: 2 },
                  data: { text: "user" },
                },
              ],
            };
            return null;
          }
          doc = BSON.deserialize(
            BSON.serialize({ ...doc, ...update.$set }),
          ) as CanvasProject;
          if (update.$unset?.agentUndo !== undefined) delete doc.agentUndo;
          return doc;
        },
      }) as unknown as Collection<CanvasProject>,
  };
  const delta = graphDelta(doc, {
    ...doc,
    nodes: [
      {
        id: "assistant",
        type: "prompt",
        position: { x: 0, y: 0 },
        data: { text: "draft" },
      },
    ],
  });
  const saved = await commitGraphEdit(
    "owner",
    id.toHexString(),
    { delta, turnId: "reply" },
    undefined,
    deps,
  );
  assert.equal(saved?.applied, true);
  assert.deepEqual(
    doc.nodes.map((n) => n.id),
    ["later", "assistant"],
  );
  assert.equal(doc.agentUndo?.messageId, "reply");
  // The browser measures both new and existing cards after the turn has committed.
  const layout = graphDelta(doc, {
    ...doc,
    nodes: doc.nodes.map((node, i) => ({
      ...node, position: { x: 0, y: i * 750 },
      data: i === 0 ? { text: "unrelated edit" } : node.data,
    })),
  });
  await commitGraphEdit("owner", String(id), { delta: layout, layoutFor: "reply" }, undefined, deps);
  assert.equal(doc.nodes[1].position.y, 750);
  const undo = () =>
    commitGraphEdit(
      "owner",
      id.toHexString(),
      { undoId: "reply" },
      undefined,
      deps,
    );
  doc.nodes[1].data.text = "user edit";
  assert.equal((await undo())?.applied, false);
  assert.equal(doc.agentUndo?.messageId, "reply");
  doc.nodes[1].data.text = "draft";
  assert.equal((await undo())?.applied, true);
  assert.deepEqual(
    doc.nodes.map((n) => n.id),
    ["later"],
  );
  assert.deepEqual(doc.nodes[0].position, { x: 1, y: 2 });
  assert.equal(doc.nodes[0].data.text, "unrelated edit");
  assert.equal(await undo(), null);
});
