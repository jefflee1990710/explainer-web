import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { selection, selectedId, needsCanvas } from "./canvas-selection";
import type { McpApiKey } from "@/model/mcp";
process.env.MCP_CANVAS_SECRET = "test-only";
const key = { _id: new ObjectId(), clerkUserId: "a", keyHash: "test" } as McpApiKey;
test("two conversations, expiry, account and key isolation", () => {
  const a = new ObjectId().toHexString(),
    b = new ObjectId().toHexString();
  const first = selection(key, a),
    second = selection(key, b);
  assert.equal(selectedId(key, second), b);
  assert.equal(selectedId(key, first), a);
  for (const token of [undefined, first + "x", selection(key, a, 0), first.replace(a, b)])
    assert.equal(selectedId(key, token), null);
  assert.equal(selectedId({ ...key, clerkUserId: "b" }, first), null);
  assert.equal(selectedId({ ...key, _id: new ObjectId() }, first), null);
});
test("creation is gated by default", () => {
  for (const name of ["get_account", "list_canvases", "select_canvas", "create_canvas", "list_characters"])
    assert.equal(needsCanvas(name), false);
  for (const name of ["refresh_video", "create_character", "generate_life_caption", "future_tool"])
    assert.equal(needsCanvas(name), true);
});

test("graph operations validate inputs and never dispatch paid tools", async () => {
  const { createWorkingGraph } = await import("@/service/canvas-agent/working-graph");
  const { applyOperation, operations } = await import("./canvas-operations");
  const g = createWorkingGraph({ nodes: [], edges: [], catalog: [], assets: [] });
  for (const { name } of operations()) assert.ok(operations(name)[0].input, name);
  await assert.rejects(applyOperation(g, "request_execution", {}));
  await assert.rejects(applyOperation(g, "add_prompt_node", {}));
  await applyOperation(g, "add_prompt_node", { text: "hello" });
  assert.equal(g.nodes[0].data.text, "hello");
});
test("output import is idempotent and only attaches selected media", async () => {
  const { outputNodes, selectOutput } = await import("./canvas-outputs");
  const frames = [1, 2].map((clipNumber) => ({
    clipNumber,
    status: "completed",
    position: "start",
    blobUrl: `https://example.org/${clipNumber}`,
  }));
  const selected = selectOutput(
    "regenerate_frame",
    { frames, finalUrl: "https://example.org/private.mp4" },
    { clipNumber: 2, position: "start" },
  );
  assert.deepEqual(
    outputNodes("regenerate_frame", selected, []).map((n) => n.data.mediaUrl),
    [frames[1].blobUrl],
  );
  const video = { id: "v", finalUrl: "https://example.org/v.mp4", privateField: "secret" };
  const nodes = outputNodes("create_video", video, []);
  assert.ok(nodes.some((n) => n.data.mediaUrl === video.finalUrl));
  assert.equal(JSON.stringify(nodes).includes("secret"), false);
  assert.deepEqual(outputNodes("create_video", video, nodes), []);
});

test("MCP handshake, catalog, missing selection, selected read and revocation", async (t) => {
  const { createExplainerMcpServer } = await import("./server");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const server = createExplainerMcpServer({ clerkUserId: "a" } as import("@/model/user").AppUser, key);
  const client = new Client({ name: "canvas-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const globals = globalThis as typeof globalThis & {
    _mongoClientPromise?: Promise<import("mongodb").MongoClient>;
    _mongoClient?: import("mongodb").MongoClient;
  };
  const old = { _mongoClientPromise: globals._mongoClientPromise, _mongoClient: globals._mongoClient };
  t.after(async () => {
    Object.assign(globals, old);
    await client.close();
    await server.close();
  });
  const project = {
    _id: new ObjectId(),
    clerkUserId: "a",
    title: "Selected",
    nodes: [],
    edges: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let projects = [project];
  const deliveries = new Map<string, { _id: ObjectId; canvasId: string }>();
  const queue = {
    createIndex: async () => {},
    insertOne: async (row: { _id: ObjectId; canvasId: string }) => deliveries.set(String(row._id), row),
    findOne: async ({ _id, canvasId }: { _id: ObjectId; canvasId: string }) => {
      const row = deliveries.get(String(_id));
      return row?.canvasId === canvasId ? row : null;
    },
    deleteOne: async ({ _id }: { _id: ObjectId }) => deliveries.delete(String(_id)),
  };
  let busy = true;
  const canvases = {
    updateOne: async () => ({ matchedCount: 1 }),
    findOneAndUpdate: async (_: unknown, update: { $set: Partial<typeof project> }) => {
      if (busy) throw Error("busy");
      Object.assign(project, update.$set);
      return { ...project };
    },
    createIndex: async () => {},
    find: () => ({ sort: () => ({ toArray: async () => projects }) }),
    findOne: async ({ _id }: { _id: ObjectId }) => projects.find((p) => p._id.equals(_id)),
  };
  const calls = { createIndex: async () => {}, insertOne: async () => {}, updateOne: async () => {} };
  globals._mongoClientPromise = Promise.resolve({
    withSession: (run: (s: unknown) => unknown) =>
      run({ inTransaction: () => true, withTransaction: (work: () => unknown) => work() }),
    db: () => ({
      collection: (name: string) =>
        name === "canvas_projects" ? canvases : name === "mcpCanvasDeliveries" ? queue : calls,
    }),
  } as unknown as import("mongodb").MongoClient);
  await server.connect(b);
  await client.connect(a);
  assert.match(client.getInstructions()!, /Ask the user/);
  const { tools } = await client.listTools();
  assert.ok(tools.length >= 99);
  assert.equal(tools.filter((t) => !t.name.includes("canvas") && needsCanvas(t.name)).length, 60);
  for (const tool of tools)
    assert.equal(!!tool.inputSchema.properties?.canvasSelection, needsCanvas(tool.name), tool.name);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    if (!text.startsWith("{")) throw Error(text);
    return JSON.parse(text);
  };
  const blocked = await call("generate_remaining", { videoId: "missing" });
  assert.equal(blocked.code, "CANVAS_SELECTION_REQUIRED");
  assert.equal(blocked.canvases.length, 1);
  const { canvasSelection } = await call("select_canvas", { id: String(project._id) });
  assert.equal((await call("canvas_read", { canvasSelection })).project.title, "Selected");
  const { attachOutput, retryOutput } = await import("./canvas-outputs");
  const callId = new ObjectId();
  const original = String(project._id);
  const result = await attachOutput("a", original, callId, "generate_life_caption", { caption: "Hello" }, {});
  assert.equal(result?.status, "retry_pending");
  await assert.rejects(retryOutput("a", String(new ObjectId()), callId));
  busy = false;
  assert.equal((await call("canvas_sync", { canvasSelection, callId: String(callId) })).added, 1);
  assert.equal(deliveries.size, 0);
  assert.equal((await call("canvas_read", { canvasSelection })).project.nodes[0].data.text, "Hello");
  await call("canvas_undo", { canvasSelection, undoId: String(callId) });
  assert.equal((await call("canvas_read", { canvasSelection })).project.nodes.length, 0);
  projects = [];
  assert.equal((await call("canvas_read", { canvasSelection })).code, "CANVAS_SELECTION_REQUIRED");
  assert.deepEqual((await call("list_canvases")).canvases, []);
});
