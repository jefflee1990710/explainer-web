import { usersCollection } from "@/dao";
import type { AppUser } from "@/model/user";
import { buildMarketingConsentUpdate } from "@/service/legal/versions";
import { sendOperatorUnsubscribeEmail } from "@/service/notify/operator-email";
import { readUnsubscribeToken } from "@/service/notify/unsubscribe-token";

export async function findUnsubscribeUser(token: string) {
  const payload = readUnsubscribeToken(token);
  if (!payload) return null;
  const user = await (await usersCollection()).findOne({ clerkUserId: payload.u });
  if (!user?.email || user.email.trim().toLowerCase() !== payload.e) return null;
  return user;
}

// Opt the account out of marketing mail, then tell the operator if this was a real change.
export async function unsubscribeMarketingUser(
  user: Pick<AppUser, "_id" | "name" | "email" | "marketingEmailsAllowed">,
  source: "email" | "settings",
) {
  const now = new Date();
  const wasAllowed = Boolean(user.marketingEmailsAllowed);
  await (await usersCollection()).updateOne(
    { _id: user._id },
    { $set: { ...buildMarketingConsentUpdate(false, now), updatedAt: now } },
  );
  if (!wasAllowed || !user.email) return { already: !wasAllowed };
  try {
    await sendOperatorUnsubscribeEmail({
      name: user.name,
      email: user.email,
      at: now,
      source,
    });
  } catch (error) {
    console.error("[notify] operator unsubscribe email failed", error);
  }
  return { already: false };
}
