"use server";

import { after } from "next/server";
import type { CanvasSharingActionResult, CanvasSharingIdentity, RespondCanvasInvitationInput } from "@/model/canvas-sharing";
import { getAuthSession, requireAppUser } from "@/service/auth";
import { adminAuth } from "@/service/firebase/admin";
import { isSmtpConfigured, sendMail } from "@/service/notify/smtp";
import { mongoSharingRepository } from "@/dao/canvas-sharing";
import { CanvasSharingError, createCanvasSharingService } from "@/service/canvas/sharing/service";

async function identity(): Promise<CanvasSharingIdentity> {
  const session = await getAuthSession();
  if (!session) throw new CanvasSharingError("unauthenticated");
  const user = await requireAppUser();
  if (user.clerkUserId !== session.uid) throw new CanvasSharingError("unauthenticated");
  // Re-read Firebase: neither a stale cookie email nor client profile fields authorize acceptance.
  const record = await adminAuth().getUser(session.uid);
  if (record.disabled) throw new CanvasSharingError("unauthenticated");
  return { userId: record.uid, email: record.email, emailVerified: record.emailVerified };
}
function service() {
  return createCanvasSharingService({
    repository: mongoSharingRepository, now: () => new Date(),
    appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://scro.io",
    sendMail: async (input) => isSmtpConfigured() ? sendMail(input) : false,
    scheduleDelivery: (work) => after(work),
  });
}
async function result<T>(work: (actor: CanvasSharingIdentity) => Promise<T>): Promise<CanvasSharingActionResult<T>> {
  try { return { ok: true, data: await work(await identity()) }; }
  catch (error) {
    // Never return raw provider/database errors or disclose recipient account existence.
    return { ok: false, code: error instanceof CanvasSharingError ? error.code : "sharing_unavailable" };
  }
}
export async function getCanvasSharingAction(canvasId: string) {
  return result((actor) => service().get(actor, canvasId));
}
export async function inviteCanvasEditorAction(canvasId: string, email: string) {
  return result((actor) => service().invite(actor, canvasId, email));
}
export async function revokeCanvasInvitationAction(canvasId: string, invitationId: string) {
  return result(async (actor) => { await service().revoke(actor, canvasId, invitationId); return null; });
}
export async function removeCanvasEditorAction(canvasId: string, userId: string) {
  return result(async (actor) => { await service().remove(actor, canvasId, userId); return null; });
}
export async function listPendingCanvasInvitationsAction() {
  return result((actor) => service().listPending(actor));
}
export async function respondCanvasInvitationAction(input: RespondCanvasInvitationInput) {
  return result((actor) => service().respond(actor, input.invitationId, input.response, input.token));
}
