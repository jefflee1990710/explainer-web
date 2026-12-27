import { createHmac, timingSafeEqual } from "node:crypto";
import { getAppUrl } from "@/util/app-url";

type UnsubscribePayload = { u: string; e: string };

function unsubscribeSecret() {
  return (process.env.CRON_SECRET || "").trim();
}

function signBody(body: string, secret: string) {
  return createHmac("sha256", secret).update(`unsubscribe:${body}`).digest("base64url");
}

// Personal marketing unsubscribe token. Bound to one account and inbox.
export function signUnsubscribeToken(clerkUserId: string, email: string) {
  const secret = unsubscribeSecret();
  const uid = clerkUserId.trim();
  const inbox = email.trim().toLowerCase();
  if (!secret || !uid || !inbox) return null;
  const body = Buffer.from(JSON.stringify({ u: uid, e: inbox } satisfies UnsubscribePayload)).toString("base64url");
  return `${body}.${signBody(body, secret)}`;
}

export function readUnsubscribeToken(token: string): UnsubscribePayload | null {
  const secret = unsubscribeSecret();
  const trimmed = token.trim();
  const dot = trimmed.lastIndexOf(".");
  if (!secret || dot <= 0) return null;
  const body = trimmed.slice(0, dot);
  const given = trimmed.slice(dot + 1);
  const expected = signBody(body, secret);
  const givenBuf = Buffer.from(given);
  const expectedBuf = Buffer.from(expected);
  if (givenBuf.length !== expectedBuf.length || !timingSafeEqual(givenBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as UnsubscribePayload;
    if (!parsed?.u || !parsed?.e) return null;
    return { u: parsed.u, e: parsed.e.trim().toLowerCase() };
  } catch {
    return null;
  }
}

export function unsubscribeUrl(clerkUserId: string, email: string) {
  const token = signUnsubscribeToken(clerkUserId, email);
  if (!token) return `${getAppUrl()}/app/settings`;
  const url = new URL("/unsubscribe", getAppUrl());
  url.searchParams.set("token", token);
  return url.toString();
}
