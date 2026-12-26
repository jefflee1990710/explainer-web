"use server";

import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getClientPromise, getDb } from "@/dao/mongo";
import { usersCollection } from "@/dao/users";
import { adminAuth } from "@/service/firebase/admin";
import { SESSION_COOKIE } from "@/service/firebase/session";
import type { OptionalId } from "mongodb";
import { trialClaimFilter, trialDay } from '@/service/billing/trial-eligibility';

const DAY = 86_400_000;
const DISPOSABLE = new Set(["mailinator.com", "10minutemail.com", "guerrillamail.com", "tempmail.com", "yopmail.com", "discard.email"]);
type TrialGrant = { clerkUserId: string; emailHash: string; ipHash: string; deviceHash: string; createdAt: Date; hkDay: string };
type TrialGuard = { _id: "daily-hk20"; hkDay: string; count: number; updatedAt: Date };
export type TrialClaimResult = { ok: true; canvasUrl: string } | { ok: false; code: string };
const hash = (value: string) => createHash("sha256").update(`${process.env.TRIAL_HASH_SALT ?? ""}:${value}`).digest("hex");
async function verifyTurnstile(token: string, ip: string | null) { const secret = process.env.TURNSTILE_SECRET_KEY; if (!secret || !token || token.length > 4096) return false; const body = new URLSearchParams({ secret, response: token }); if (ip) body.set("remoteip", ip); try { const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, cache: "no-store" }); return res.ok && Boolean((await res.json() as { success?: boolean }).success); } catch { return false; } }

// Atomically grants the isolated seven-day trial wallet under an HK-midnight guard.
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
  const tx = client.startSession(); try { const result = await tx.withTransaction(async () => {
    // Recompute on transaction retry, including retries across HK midnight.
    const now = new Date();
    const day = trialDay(now);
    const current = await guards.findOneAndUpdate({ _id: 'daily-hk20' }, {
      $setOnInsert: { hkDay: day, count: 0 }, $set: { updatedAt: now },
    }, { upsert: true, returnDocument: 'after', session: tx });
    if (!current || current.hkDay > day) return false;
    const count = current.hkDay === day ? current.count : 0;
    if (count >= 20) return false;
    const existing = await grants.findOne(trialClaimFilter(identity.uid, hash(email), hash(ip), hash(deviceId), now), { session: tx });
    if (existing) return false;
    const user = await users.findOne({ clerkUserId: identity.uid }, { session: tx }); if (!user || user.isBlocked || user.createdAt.getTime() < launchMs) return false;
    const updated = await users.updateOne({ clerkUserId: identity.uid }, { $set: { trialCreditUsd: 1, trialExpiresAt: new Date(now.getTime() + 7 * DAY), updatedAt: now } }, { session: tx }); if (updated.matchedCount !== 1) return false;
    await grants.insertOne({ clerkUserId: identity.uid, emailHash: hash(email), ipHash: hash(ip), deviceHash: hash(deviceId), createdAt: now, hkDay: day }, { session: tx });
    await guards.updateOne({ _id: "daily-hk20" }, { $set: { hkDay: day, count: count + 1, updatedAt: now } }, { session: tx }); return true;
  }); return result ? { ok: true, canvasUrl: "/app/canvas" } : { ok: false, code: "already-claimed-or-limit" }; } finally { await tx.endSession(); }
}
