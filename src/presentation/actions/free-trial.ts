"use server";

import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getClientPromise, getDb } from "@/dao/mongo";
import { usersCollection } from "@/dao/users";
import { adminAuth } from "@/service/firebase/admin";
import { SESSION_COOKIE } from "@/service/firebase/session";
import type { OptionalId } from "mongodb";
import { verifyTurnstile } from '@/service/billing/trial-turnstile';
import { trialClaimFilter, trialDay } from '@/service/billing/trial-eligibility';
import { applyPackPurchaseUsd, resolveUserUsdBalance } from '@/service/billing/credit-balance';

const DISPOSABLE = new Set(["mailinator.com", "10minutemail.com", "guerrillamail.com", "tempmail.com", "yopmail.com", "discard.email"]);
type TrialGrant = { clerkUserId: string; emailHash: string; ipHash: string; deviceHash: string; createdAt: Date; hkDay: string };
type TrialGuard = { _id: "daily-hk20"; hkDay: string; count: number; updatedAt: Date };
export type TrialClaimCode = 'unavailable' | 'invalid-device' | 'sign-in-required' | 'email-not-verified' | 'disposable-email' | 'missing-ip' | 'turnstile' | 'daily-limit' | 'already-claimed' | 'blocked' | 'account-unavailable';
export type TrialClaimResult = { ok: true; canvasUrl: string } | { ok: false; code: TrialClaimCode };
const hash = (value: string) => createHash("sha256").update(`${process.env.TRIAL_HASH_SALT ?? ""}:${value}`).digest("hex");

// Atomically grants permanent regular credits under the existing HK-midnight guard.
export async function claimTrialAction(token: string, deviceId: string): Promise<TrialClaimResult> {
  const launch = process.env.TRIAL_START_AT; const launchMs = launch ? Date.parse(launch) : NaN;
  if (typeof token !== 'string' || typeof deviceId !== 'string' || !process.env.TRIAL_HASH_SALT || !Number.isFinite(launchMs) || !process.env.TURNSTILE_SECRET_KEY || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || Date.now() < launchMs) return { ok: false, code: "unavailable" };
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(deviceId)) return { ok: false, code: "invalid-device" };
  const jar = await cookies(); const session = jar.get(SESSION_COOKIE)?.value; if (!session) return { ok: false, code: "sign-in-required" };
  const identity = await adminAuth().verifySessionCookie(session, true); const firebaseUser = await adminAuth().getUser(identity.uid);
  if (!firebaseUser.email || !firebaseUser.emailVerified) return { ok: false, code: "email-not-verified" };
  const email = firebaseUser.email.toLowerCase(); const domain = email.split("@")[1] ?? ""; if (DISPOSABLE.has(domain)) return { ok: false, code: "disposable-email" };
  const h = await headers(); const ip = (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim(); if (!ip) return { ok: false, code: "missing-ip" }; if (!(await verifyTurnstile(token, ip))) return { ok: false, code: "turnstile" };
  const db = await getDb(); const users = await usersCollection(); const grants = db.collection<OptionalId<TrialGrant>>("trial_grants"); const guards = db.collection<TrialGuard>("trial_trial_guards"); const client = await getClientPromise();
  const tx = client.startSession(); try { const result = await tx.withTransaction(async (): Promise<TrialClaimResult> => {
    // Account age is irrelevant; only the campaign launch and existing claim guards apply.
    const user = await users.findOne({ clerkUserId: identity.uid }, { session: tx });
    if (!user) return { ok: false, code: 'account-unavailable' };
    if (user.isBlocked) return { ok: false, code: 'blocked' };
    // Recompute on transaction retry, including retries across HK midnight.
    const now = new Date();
    const day = trialDay(now);
    const current = await guards.findOneAndUpdate({ _id: 'daily-hk20' }, {
      $setOnInsert: { hkDay: day, count: 0 }, $set: { updatedAt: now },
    }, { upsert: true, returnDocument: 'after', session: tx });
    if (!current || current.hkDay > day) return { ok: false, code: 'unavailable' };
    const count = current.hkDay === day ? current.count : 0;
    // Do not disclose which identity or shared-network guard matched.
    const existing = await grants.findOne(trialClaimFilter(identity.uid, hash(email), hash(ip), hash(deviceId), now), { session: tx });
    if (existing) return { ok: false, code: 'already-claimed' };
    if (count >= 20) return { ok: false, code: 'daily-limit' };
    // Use the regular pack wallet semantics without recording a cash purchase or touching legacy trial funds.
    const next = applyPackPurchaseUsd(resolveUserUsdBalance(user), 1);
    const updated = await users.updateOne({ clerkUserId: identity.uid }, { $set: { ...next, creditMigratedAt: user.creditMigratedAt ?? now, updatedAt: now } }, { session: tx });
    if (updated.matchedCount !== 1) return { ok: false, code: 'account-unavailable' };
    await grants.insertOne({ clerkUserId: identity.uid, emailHash: hash(email), ipHash: hash(ip), deviceHash: hash(deviceId), createdAt: now, hkDay: day }, { session: tx });
    await guards.updateOne({ _id: "daily-hk20" }, { $set: { hkDay: day, count: count + 1, updatedAt: now } }, { session: tx });
    return { ok: true, canvasUrl: '/app/canvas' };
  }); return result ?? { ok: false, code: 'unavailable' }; } finally { await tx.endSession(); }
}
