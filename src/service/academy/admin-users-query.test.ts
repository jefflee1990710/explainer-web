import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { MongoClient, ObjectId } from "mongodb";
import { buildAdminUsersPipeline } from "./admin-users-query";
import { resolveUsersSort, usersPageHref, nextUsersSort } from "./admin-users-pagination";
import { resolveUserUsdBalance } from "../billing/credit-balance";

let client: MongoClient;
let process: ChildProcess;
let directory: string;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "scro-users-test-"));
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  const port = address.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  process = spawn("mongod", ["--dbpath", directory, "--bind_ip", "127.0.0.1", "--port", String(port), "--nounixsocket"], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    process.stdout!.on("data", (data) => { if (data.toString().includes("Waiting for connections")) resolve(); });
    process.on("error", reject);
    process.on("exit", (code) => reject(new Error(`Test mongod exited ${code}`)));
  });
  client = await new MongoClient(`mongodb://127.0.0.1:${port}`).connect();
});
after(async () => {
  await client?.close();
  if (process && process.exitCode === null) {
    const stopped = new Promise((resolve) => process.once("exit", resolve));
    process.kill("SIGTERM");
    await stopped;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("sort URL input is allowlisted, defaults newest, toggles and survives pagination", () => {
  assert.deepEqual(resolveUsersSort(undefined, undefined), { sort: "createdAt", direction: "desc" });
  assert.deepEqual(resolveUsersSort("$where", "asc"), { sort: "createdAt", direction: "desc" });
  assert.deepEqual(resolveUsersSort("email", "hack"), { sort: "email", direction: "asc" });
  assert.deepEqual(nextUsersSort({ sort: "email", direction: "asc" }, "email"), { sort: "email", direction: "desc" });
  assert.deepEqual(nextUsersSort({ sort: "email", direction: "desc" }, "remainingUsd"), { sort: "remainingUsd", direction: "asc" });
  assert.equal(usersPageHref(3, { sort: "totalTopupUsd", direction: "desc" }), "/scroadmin/users?page=3&sort=totalTopupUsd&direction=desc");
});

test("remaining USD matches canonical balance including legacy without counting bonus twice", async () => {
  const db = client.db("balance");
  const fixtures = [
    { creditUsd: 10.12345, bonusCreditUsd: 5, credits: 999 },
    { credits: 145, bonusCredits: 25 },
    { creditUsd: -1.5 },
    { creditUsd: 0, credits: 100 },
    { creditUsd: Number.NaN, credits: 25 },
    {},
  ];
  await db.collection("users").insertMany(fixtures.map((value, index) => ({ ...value, name: String(index), clerkUserId: String(index) })));
  const rows = await db.collection("users").aggregate(buildAdminUsersPipeline(1, { sort: "name", direction: "asc" })).toArray();
  assert.deepEqual(rows.map((row) => row.remainingUsd), fixtures.map((value) => resolveUserUsdBalance(value).creditUsd));
  assert.ok(rows.every((row) => !("processedCheckoutIds" in row) && !("clerkUserId" in row)));
});

test("purchased original credit is counted once, legacy converted, other sources excluded and missing history flagged", async () => {
  const db = client.db("topups");
  await db.collection("users").insertMany([
    { clerkUserId: "buyer", processedCheckoutIds: ["a", "a", "b", "gift", "missing"] },
    { clerkUserId: "empty" },
  ]);
  await db.collection("creditLots").insertMany([
    { clerkUserId: "buyer", source: "pack", sourceId: "a", creditUsdOriginal: 12, creditUsdRemaining: 0, amountPaidCents: 1000 },
    { clerkUserId: "buyer", source: "pack", sourceId: "a", creditUsdOriginal: 12, amountPaidCents: 1000 },
    { clerkUserId: "buyer", source: "pack", sourceId: "b", creditsOriginal: 100, creditsRemaining: 5, amountPaidCents: 300 },
    { clerkUserId: "buyer", source: "pack", sourceId: "gift", creditUsdOriginal: 50, amountPaidCents: 0 },
    { clerkUserId: "buyer", source: "subscription", sourceId: "monthly", creditUsdOriginal: 100, amountPaidCents: 1000 },
    { clerkUserId: "buyer", source: "bonus", sourceId: "bonus", creditUsdOriginal: 200, amountPaidCents: 1000 },
    { clerkUserId: "buyer", source: "pack", sourceId: "pending", creditUsdOriginal: 500, amountPaidCents: 5000 },
    { clerkUserId: "other", source: "pack", sourceId: "a", creditUsdOriginal: 1000, amountPaidCents: 5000 },
  ]);
  const rows = await db.collection("users").aggregate(buildAdminUsersPipeline(1, { sort: "totalTopupUsd", direction: "desc" })).toArray();
  assert.equal(rows[0].totalTopupUsd, 16);
  assert.equal(rows[0].topupHistoryIncomplete, true);
  assert.equal(rows[1].totalTopupUsd, 0);
  assert.equal(rows[1].topupHistoryIncomplete, false);
});

test("history completeness distinguishes recorded purchases and gifts from missing lots or original amounts", async () => {
  const db = client.db("history");
  await db.collection("users").insertMany([
    { clerkUserId: "complete", processedCheckoutIds: ["paid", "paid"] },
    { clerkUserId: "gift", processedCheckoutIds: ["gift"] },
    { clerkUserId: "missing", processedCheckoutIds: ["missing"] },
    { clerkUserId: "no-original", processedCheckoutIds: ["no-original"] },
  ]);
  await db.collection("creditLots").insertMany([
    { clerkUserId: "complete", source: "pack", sourceId: "paid", creditUsdOriginal: 12, amountPaidCents: 1000 },
    { clerkUserId: "gift", source: "pack", sourceId: "gift", creditUsdOriginal: 12, amountPaidCents: 0 },
    { clerkUserId: "no-original", source: "pack", sourceId: "no-original", amountPaidCents: 1000 },
  ]);
  const rows = await db.collection("users").aggregate(buildAdminUsersPipeline(1, { sort: "totalTopupUsd", direction: "desc" })).toArray();
  assert.equal(rows.filter((row) => row.topupHistoryIncomplete).length, 2);
  assert.equal(rows[0].totalTopupUsd, 12);
  assert.equal(rows[0].topupHistoryIncomplete, false);
  assert.equal(rows.filter((row) => row.totalTopupUsd === 0 && !row.topupHistoryIncomplete).length, 1);
});

test("every column sorts globally before bounded pagination with a stable id tie breaker", async () => {
  const db = client.db("sorting");
  await db.collection("users").insertMany(Array.from({ length: 55 }, (_, i) => ({
    _id: new ObjectId(i.toString(16).padStart(24, "0")), clerkUserId: String(i),
    name: String(i).padStart(2, "0"), email: String(i).padStart(2, "0"), creditUsd: i,
    createdAt: new Date(i * 1000), processedCheckoutIds: [String(i)],
  })));
  await db.collection("creditLots").insertMany(Array.from({ length: 55 }, (_, i) => ({ clerkUserId: String(i), source: "pack", sourceId: String(i), creditUsdOriginal: i, amountPaidCents: 100 })));
  for (const sort of ["name", "email", "createdAt", "remainingUsd", "totalTopupUsd"] as const) {
    const first = await db.collection("users").aggregate(buildAdminUsersPipeline(1, { sort, direction: "desc" })).toArray();
    const second = await db.collection("users").aggregate(buildAdminUsersPipeline(2, { sort, direction: "desc" })).toArray();
    assert.equal(first.length, 50);
    assert.equal(first[0].name, "54");
    assert.equal(second.length, 5);
    assert.equal(second[0].name, "04");
  }
  await db.collection("users").updateMany({}, { $set: { creditUsd: 1 } });
  const tied = await db.collection("users").aggregate(buildAdminUsersPipeline(2, { sort: "remainingUsd", direction: "asc" })).toArray();
  assert.deepEqual(tied.map((row) => row.name), ["50", "51", "52", "53", "54"]);
});
