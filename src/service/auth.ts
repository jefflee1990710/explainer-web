import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import {
  bindReferralOnSignup,
  ensureAffiliateProfile,
} from "@/service/affiliate/engine";
import { AFFILIATE_ENABLED, isAffiliateAccount } from "@/service/affiliate/enabled";
import { pickReferralCode } from "@/service/affiliate/referral-code";
import { REFERRAL_COOKIE } from "@/service/affiliate/rates";
import { withUnlimitedCredits } from "@/service/billing/unlimited-credits";
import type { UserRecord } from "firebase-admin/auth";
import { grantWelcomeCredit } from "@/service/billing/grant-welcome-credit";
import { seedStarterCharacters } from "@/service/character/starter-cast";
import { usersCollection } from "@/dao";
import { isEmailOrUidBlocked } from "@/dao/blocked-users";
import { adminAuth } from "@/service/firebase/admin";
import { SESSION_COOKIE } from "@/service/firebase/session";
import { mcpUserStore } from "@/service/mcp/api-keys";
import type { AppUser } from "@/model/user";

async function readAcquisitionCookie(): Promise<AppUser["acquisition"]> {
  try {
    const raw = (await cookies()).get("scro_acquisition")?.value;
    return raw ? { ...JSON.parse(decodeURIComponent(raw)), capturedAt: new Date() } : undefined;
  } catch { return undefined; }
}

// Firebase session cookie, or null when the visitor is signed out.
export const getAuthSession = cache(async () => {
  try {
    const session = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!session) return null;
    return await adminAuth().verifySessionCookie(session, true);
  } catch {
    return null;
  }
});

// Firebase identity fields shared by the cookie session and the mobile ID-token path.
export type FirebaseIdentity = {
  uid: string;
  email?: string;
  name?: string;
  emailVerified?: boolean;
  deviceId?: string | null;
  clientIp?: string | null;
};

// Upsert the Mongo user from a verified Firebase identity.
// clerkUserId stores the Firebase uid so existing queries keep working.
// Used by the web session (below) and by the mobile REST API (src/service/api/auth.ts).
export async function upsertAppUserFromIdentity(
  identity: FirebaseIdentity,
  options: { readReferralCookie?: boolean; referralCode?: string; freshRecord?: UserRecord } = {},
): Promise<AppUser> {
  const email = identity.email || "";
  const name = identity.name || email.split("@")[0] || "User";
  const uid = identity.uid;

  const blockCheck = await isEmailOrUidBlocked(email, uid);
  if (blockCheck.blocked) {
    throw new Error(blockCheck.reason || "該帳號因違反服務條款已被停權，無法使用本服務。");
  }

  const users = await usersCollection();
  const existing = await users.findOne({ clerkUserId: uid });
  if (existing?.isBlocked) {
    throw new Error(existing.blockedReason || "該帳號因違反服務條款已被停權，無法使用本服務。");
  }
  const now = new Date();
  const acquisition = await readAcquisitionCookie();

  if (existing) {
    // Skip a write on every navigation when the profile is unchanged.
    let updated = existing;
    if (existing.email !== email || existing.name !== name) {
      await users.updateOne(
        { clerkUserId: uid },
        { $set: { email, name, updatedAt: now } },
      );
      updated = { ...existing, email, name, updatedAt: now };
    }
    updated = await grantWelcomeCredit(updated, options.freshRecord);
    if (isAffiliateAccount(updated)) await ensureAffiliateProfile(updated);
    return withUnlimitedCredits(updated);
  }

  // ?ref= on the registration link wins. The cookie covers a return visit that lost the query.
  // Ignored while affiliate is off. The mobile API has no browser cookie jar.
  let referralCode: string | undefined;
  if (AFFILIATE_ENABLED) {
    let fromCookie: string | undefined;
    if (options.readReferralCookie !== false) {
      try {
        fromCookie = (await cookies()).get(REFERRAL_COOKIE)?.value;
      } catch {
        fromCookie = undefined;
      }
    }
    referralCode = pickReferralCode(options.referralCode, fromCookie);
  }

  // Terms and privacy are accepted in the first-login dialog, not at account creation.
  // Initialize only on insert; a concurrent login must not reset an existing wallet.
  const inserted = await users.updateOne(
    { clerkUserId: uid },
    {
      $set: { email, name, updatedAt: now },
      $setOnInsert: {
        clerkUserId: uid,
        welcomeCreditPending: true,
        creditUsd: 0,
        bonusCreditUsd: 0,
        creditLimitUsd: 0,
        creditMigratedAt: now,
        ...(acquisition ? { acquisition } : {}),
        createdAt: now,
      },
    },
    { upsert: true },
  );

  let user = await users.findOne({ clerkUserId: uid });
  if (!user) {
    throw new Error("無法建立使用者");
  }

  user = await grantWelcomeCredit(user, options.freshRecord);
  if (inserted.upsertedCount > 0) {
    try {
      await seedStarterCharacters(user);
    } catch (error) {
      console.error(
        "seedStarterCharacters failed",
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (AFFILIATE_ENABLED) {
    user = await bindReferralOnSignup(user, referralCode);
    if (isAffiliateAccount(user)) await ensureAffiliateProfile(user);
  }
  return withUnlimitedCredits(user);
}

// Upsert the Mongo user from the Firebase session cookie.
// React cache() dedupes layout + page calls within one navigation request.
const requireAppUserImpl = cache(async (): Promise<AppUser> => {
  const session = await getAuthSession();
  // Missing or expired session. redirect() is control flow, so build prerender does not 500.
  if (!session) redirect("/sign-in?next=/app/canvas");
  return upsertAppUserFromIdentity({
    uid: session.uid,
    email: session.email,
    name: session.name,
    emailVerified: session.email_verified,
  });
});

export async function requireAppUser(): Promise<AppUser> {
  // MCP API-key requests bind the user here so existing actions work unchanged.
  const mcpUser = mcpUserStore.getStore();
  if (mcpUser) return withUnlimitedCredits(mcpUser);
  return requireAppUserImpl();
}

// Task list / meters only need the auth id — skip affiliate upsert.
export async function requireClerkUserId(): Promise<string> {
  const mcpUser = mcpUserStore.getStore();
  if (mcpUser) return mcpUser.clerkUserId;
  const session = await getAuthSession();
  if (!session) redirect("/sign-in?next=/app/canvas");
  return session.uid;
}
