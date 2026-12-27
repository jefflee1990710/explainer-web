"use server";

import { findUnsubscribeUser, unsubscribeMarketingUser } from "@/service/notify/unsubscribe";

// Confirm from the email button. GET must not unsubscribe: scanners open links.
export async function unsubscribeByTokenAction(token: string) {
  const user = await findUnsubscribeUser(token);
  if (!user) return { ok: false as const, error: "invalid" as const };
  const result = await unsubscribeMarketingUser(user, "email");
  return { ok: true as const, email: user.email, already: result.already };
}
