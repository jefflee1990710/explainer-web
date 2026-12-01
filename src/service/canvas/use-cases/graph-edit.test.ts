import assert from "node:assert/strict";
import test from "node:test";
import { BSON, ObjectId, type Collection } from "mongodb";
import { graphDelta } from "@/service/canvas-agent/reconcile";
import type { CanvasProject } from "@/model/canvas";
import { commitGraphEdit } from "./graph-edit";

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
          assert.equal(filter.clerkUserId, "owner");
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
  assert.equal(await undo(), null);
});
