import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { ObjectId } from "mongodb";
import ts from "typescript";
import type { AffiliateLedgerEntry, CreditLot } from "@/model/affiliate";
import * as usd from "@/service/billing/usd";
import * as rates from "./rates";
import * as enabled from "./enabled";
import * as fifo from "./lots";
import { BASIC_AFFILIATE_PLAN } from '@/model/affiliate-plan';

// Run the real engine against in-memory collections, never a live payment or database service.
for (const customPlans of [false, true]) test(`purchase retries preserve ${customPlans ? 'mixed plan original tiers and snapshots' : 'Basic rates'} and FIFO refunds`, async () => {
  const uplines = [1, 2, 3].map(tier => ({ _id: new ObjectId(), clerkUserId: `u${tier}`, affiliateEnabled: !customPlans || tier !== 2, affiliatePlanId: customPlans ? `plan-${tier}` : undefined }));
  const buyer = { clerkUserId: "buyer", uplineUserIds: uplines.map(u => u._id) };
  const lots: CreditLot[] = [];
  const entries = new Map<string, AffiliateLedgerEntry>();
  const balances = new Map<string, number>();
  type Receipt = { _id: string; clerkUserId: string };
  const receipts = new Map<string, Receipt>();
  const createIndex = async () => {};
  const dependencies = {
    mongodb: { ObjectId },
    './plans': { resolveAffiliatePlan: async (id?: string) => id ? { id, version: 7, ratesBps: id === 'plan-1' ? [1000, 0, 0] : [0, 0, 100] } : BASIC_AFFILIATE_PLAN },
    "@/service/affiliate/enabled": enabled,
    "@/service/affiliate/rates": rates,
    "@/service/affiliate/lots": fifo,
    "@/service/affiliate/code": {},
    "@/service/billing/usd": usd,
    "@/dao/mongo": {
      getClientPromise: async () => ({ withSession: (run: (session: object) => unknown) => run({ withTransaction: (fn: () => unknown) => fn() }) }),
      getDb: async () => ({ collection: () => ({
        findOne: async ({ _id }: Receipt) => receipts.get(_id),
        insertOne: async (receipt: Receipt) => receipts.set(receipt._id, receipt),
        updateOne: async ({ _id }: Receipt, { $set }: { $set: object }) => Object.assign(receipts.get(_id)!, $set),
      }) }),
    },
    "@/dao": {
      usersCollection: async () => ({ findOne: async () => buyer, find: () => ({ toArray: async () => uplines }) }),
      affiliateLedgerCollection: async () => ({
        createIndex,
        updateOne: async ({ eventKey }: AffiliateLedgerEntry, { $setOnInsert }: { $setOnInsert: AffiliateLedgerEntry }) => {
          if (entries.has(eventKey)) return { upsertedCount: 0 };
          entries.set(eventKey, $setOnInsert);
          return { upsertedCount: 1 };
        },
      }),
      affiliatesCollection: async () => ({
        updateOne: async ({ clerkUserId }: Receipt, { $inc }: { $inc: { pendingCents: number } }) => {
          balances.set(clerkUserId, (balances.get(clerkUserId) ?? 0) + $inc.pendingCents);
          return { matchedCount: 1 };
        },
      }),
      creditLotsCollection: async () => ({
        createIndex,
        find: () => ({ sort: () => ({ toArray: async () => lots }) }),
        findOne: async ({ sourceId }: CreditLot) => lots.find(l => l.sourceId === sourceId),
        insertOne: async (lot: CreditLot) => lots.push({ ...lot, _id: new ObjectId() }),
        updateOne: async (filter: CreditLot, update: { $setOnInsert?: CreditLot; $set?: Partial<CreditLot> }) => {
          if (update.$setOnInsert) {
            if (lots.some(l => l.sourceId === filter.sourceId)) return { upsertedCount: 0 };
            lots.push({ ...update.$setOnInsert, _id: new ObjectId() });
            return { upsertedCount: 1 };
          }
          Object.assign(lots.find(l => l._id.equals(filter._id))!, update.$set);
          return { modifiedCount: 1 };
        },
      }),
    },
  };
  const compiled = ts.transpileModule(readFileSync(new URL("./engine.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const engine = {} as typeof import("./engine");
  runInNewContext(compiled, { exports: engine, require: (id: keyof typeof dependencies) => dependencies[id] });
  for (const amountPaidCents of [0, 0, 10000, 10000]) {
    const sourceId = `in_${amountPaidCents}`;
    await engine.recordPurchaseCommission({
      buyerClerkUserId: buyer.clerkUserId, amountPaidCents, creditUsd: 100, eventKey: `invoice:${sourceId}`,
      lot: { source: "subscription", sourceId, amountPaidCents, creditUsd: 100 },
    });
    if (!amountPaidCents) assert.equal(entries.size, 0);
  }
  assert.deepEqual([...balances.values()], customPlans ? [1000, 100] : [400, 75, 25]);
  assert.deepEqual(lots.map(l => l.cashCentsPerUsd), [0, 100]);
  for (let i = 0; i < 2; i++) await engine.recordConsumeCommission("buyer", 100, "free");
  assert.deepEqual(lots.map(l => l.creditUsdRemaining), [0, 100]);
  await engine.recordConsumeCommission("buyer", 60, "paid");
  await engine.reverseConsumeCommission("buyer", 100, "free");
  for (let i = 0; i < 2; i++) await engine.reverseConsumeCommission("buyer", 15, "paid", { partialRefundEventKey: "r1" });
  await engine.reverseConsumeCommission("buyer", 60, "paid");
  assert.deepEqual(lots.map(l => l.creditUsdRemaining), [0, 40, 100, 15, 45]);
  assert.deepEqual(lots.map(l => l.amountPaidCents), [0, 10000, 0, 1500, 4500]);
  assert.deepEqual([...entries.values()].map(e => e.kind), customPlans ? ['buy', 'buy'] : ['buy', 'buy', 'buy']);
  assert.deepEqual([...entries.values()].map(e => [e.tier, e.planId, e.planVersion, e.rateBps]), customPlans ? [[1, 'plan-1', 7, 1000], [3, 'plan-3', 7, 100]] : [[1, 'basic', 1, 400], [2, 'basic', 1, 75], [3, 'basic', 1, 25]]);
  assert.deepEqual([...balances.values()], customPlans ? [1000, 100] : [400, 75, 25]);
});
