import { selection } from "./canvas-selection";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectId, type MongoClient } from "mongodb";
import type { McpApiKey, McpToolCall } from "@/model/mcp";
import type { AppUser } from "@/model/user";
import { consumeCreditUsd, refundCreditUsd } from "@/service/billing/credits";
import { wrapTool } from "./wrap-tool";

// Exercise the actual wallet retry loop and wrapper against in-memory Mongo collections.
test("MCP isolates concurrent batches and reconciles partial failures and delayed refunds", async (t) => {
  process.env.MCP_CANVAS_SECRET = "test-only";
  const uid = "test-user";
  const user = { clerkUserId: uid, creditUsd: 10, bonusCreditUsd: 0 } as AppUser;
  const apiKey = { _id: new ObjectId(), clerkUserId: uid, keyHash: "test" } as McpApiKey;
  const canvasId = new ObjectId().toHexString();
  const canvasSelection = selection(apiKey, canvasId);
  const projects = { createIndex: async () => {}, findOne: async () => ({ _id: new ObjectId(canvasId) }) };
  const rows: McpToolCall[] = [];
  const users = {
    findOne: async () => ({ ...user }),
    updateOne: async (filter: AppUser, update: { $set: Partial<AppUser> }) => {
      if (filter.creditUsd !== user.creditUsd) return { modifiedCount: 0 };
      Object.assign(user, update.$set);
      return { modifiedCount: 1 };
    },
  };
  const calls = {
    insertOne: async (row: McpToolCall) => rows.push(row),
    updateOne: async (filter: McpToolCall, update: { $set: Partial<McpToolCall> } | unknown[]) => {
      const row = rows.find((r) => r._id.equals(filter._id) && r.clerkUserId === filter.clerkUserId);
      if (!row) return;
      if (!Array.isArray(update)) return Object.assign(row, update.$set);
      const [net, scale] = (
        update[0] as {
          $set: { chargedUsd: { $divide: [{ $max: [number, { $add: [unknown, number] }] }, number] } };
        }
      ).$set.chargedUsd.$divide;
      row.chargedUsd =
        Math.max(net.$max[0], Math.round(row.chargedUsd! * scale) + net.$max[1].$add[1]) / scale;
    },
  };
  const mongo = globalThis as typeof globalThis & {
    _mongoClientPromise?: Promise<MongoClient>;
    _mongoClient?: MongoClient;
  };
  const previous = { _mongoClientPromise: mongo._mongoClientPromise, _mongoClient: mongo._mongoClient };
  t.after(() => {
    Object.assign(mongo, previous);
  });
  mongo._mongoClientPromise = Promise.resolve({
    db: () => ({
      collection: (name: string) =>
        name === "users"
          ? users
          : name === "mcpToolCalls"
            ? calls
            : name === "canvas_projects"
              ? projects
              : {},
    }),
    withSession: async () => true,
  } as unknown as MongoClient);

  let delayedKey = "";
  const batch = wrapTool(
    user,
    apiKey,
    "generate_selected_clips",
    async (input: { partial: boolean; canvasSelection: string }) => {
      assert.equal("canvasSelection" in input, false);
      const { partial } = input;
      if (!partial) {
        delayedKey = await consumeCreditUsd(uid, 1.404);
        return { costUsd: 999 };
      }
      const [key] = await Promise.all([consumeCreditUsd(uid, 0.27), consumeCreditUsd(uid, 0.0605)]);
      await refundCreditUsd(uid, 0.135, key);
      await consumeCreditUsd(uid, 1000);
    },
  );
  const [failed, success, unrelated] = await Promise.all([
    batch({ partial: true, canvasSelection }),
    batch({ partial: false, canvasSelection }),
    consumeCreditUsd(uid, 1),
  ]);
  assert.equal(failed.isError, true);
  assert.equal(success.isError, undefined);
  assert.deepEqual(
    rows.map((r) => [r.ok, r.chargedUsd]),
    [
      [false, 0.1955],
      [true, 1.404],
    ],
  );
  const refresh = wrapTool(user, apiKey, "refresh_video", async () => {
    await consumeCreditUsd(uid, 0.135);
    await refundCreditUsd(uid, 0.234, delayedKey);
    await refundCreditUsd(uid, 1, unrelated);
  });
  await refresh({ canvasSelection });
  assert.ok(rows.every((r) => r.canvasId === canvasId));
  await refundCreditUsd(uid, 1.17, delayedKey);
  assert.deepEqual(
    rows.map((r) => r.chargedUsd),
    [0.1955, 0, 0.135],
  );
  assert.equal(user.creditUsd, 9.6695);
});
