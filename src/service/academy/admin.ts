import { redirect } from "next/navigation";
import type { AppUser } from "@/model/user";
import { getAuthSession, upsertAppUserFromIdentity } from "@/service/auth";
import { OPERATOR_NOTIFY_EMAIL } from "@/service/notify/operator-notice";

// Additional admins do not receive operator notifications.
export const SCRO_ADMIN_EMAIL = OPERATOR_NOTIFY_EMAIL;
const SCRO_ADMIN_EMAILS = new Set([SCRO_ADMIN_EMAIL, "jeff.lee.1990710@gmail.com"]);

export function isScroAdminEmail(email?: string | null): boolean {
  return SCRO_ADMIN_EMAILS.has((email || "").trim().toLowerCase());
}

export type ScroAdminAuth =
  | { ok: true; user: AppUser }
  | { ok: false; error: "unauthenticated" | "forbidden" };

// Check the current Firebase session without redirecting. Used by server actions.
export async function resolveScroAdmin(): Promise<ScroAdminAuth> {
  const session = await getAuthSession();
  if (!session) return { ok: false, error: "unauthenticated" };
  const user = await upsertAppUserFromIdentity({
    uid: session.uid,
    email: session.email,
    name: session.name,
  });
  if (!isScroAdminEmail(user.email)) return { ok: false, error: "forbidden" };
  return { ok: true, user };
}

// Gate a /scroadmin page: unsigned visitors sign in, other emails stay out.
export async function requireScroAdmin(): Promise<AppUser> {
  const resolved = await resolveScroAdmin();
  if (resolved.ok) return resolved.user;
  if (resolved.error === "unauthenticated") {
    redirect("/sign-in?next=/scroadmin");
  }
  redirect("/");
}
