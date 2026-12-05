import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import type { CanvasInvitation, CanvasInvitationDto, CanvasSharingDto, CanvasSharingErrorCode, CanvasSharingIdentity, CanvasInvitationResponseDto, PendingCanvasInvitationDto } from "@/model/canvas-sharing";
import { canvasRole } from "./access";
import type { SharingRepository, SharingTransaction } from "./repository";

export class CanvasSharingError extends Error {
  constructor(public readonly code: CanvasSharingErrorCode) { super(code); }
}
const fail = (code: CanvasSharingErrorCode): never => { throw new CanvasSharingError(code); };
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const validId = (id: string) => { if (!/^[a-f\d]{24}$/i.test(id)) fail("invalid_input"); };
const dto = (i: CanvasInvitation): CanvasInvitationDto => ({ id: i._id.toHexString(), canvasId: i.canvasId.toHexString(), email: i.email, status: i.status, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString() });
const verifiedEmail = (actor: CanvasSharingIdentity) => {
  if (!actor.userId) fail("unauthenticated");
  if (!actor.emailVerified || !actor.email) fail("unverified_email");
  return normalizeEmail(actor.email!);
};
async function owned(tx: SharingTransaction, actor: CanvasSharingIdentity) {
  const project = await tx.getProject();
  if (canvasRole(project, actor.userId) !== "owner") fail("forbidden");
  return project!;
}
export type CanvasSharingDependencies = {
  repository: SharingRepository;
  now: () => Date;
  appUrl: string;
  sendMail: (input: { to: string; subject: string; text: string; html: string }) => Promise<boolean>;
  scheduleDelivery?: (work: () => Promise<void>) => void;
};

// All authority changes run in one project-serialized Mongo transaction.
export function createCanvasSharingService({ repository, now, appUrl, sendMail, scheduleDelivery }: CanvasSharingDependencies) {
  return {
    async get(actor: CanvasSharingIdentity, canvasId: string): Promise<CanvasSharingDto> {
      validId(canvasId);
      return repository.read(canvasId, async (tx) => {
        const project = await tx.getProject(); const role = canvasRole(project, actor.userId);
        if (!role || !project) return fail("forbidden");
        const ids = project.editorUserIds ?? [];
        if (role === "editor") return { canvasId, role, editorCount: ids.length };
        const invitations = await tx.listInvitations();
        return { canvasId, role, editorCount: ids.length, editors: ids.map((userId) => ({ userId, email: invitations.find((i) => i.status === 'accepted' && i.acceptedUserId === userId)?.email })), invitations: invitations.filter((i) => (i.status === "pending" || i.status === "sending" || i.status === "send_failed") && i.expiresAt > now()).map(dto) };
      });
    },
    async invite(actor: CanvasSharingIdentity, canvasId: string, email: string): Promise<CanvasInvitationDto> {
      validId(canvasId);
      const parsed = z.string().max(254).email().safeParse(normalizeEmail(email));
      if (!parsed.success) return fail("invalid_input");
      const token = randomBytes(32).toString("base64url");
      const time = now();
      const invitation: CanvasInvitation = { _id: new ObjectId(), canvasId: new ObjectId(canvasId), inviterUserId: actor.userId, email: parsed.data, tokenHash: hash(token), status: "sending", createdAt: time, updatedAt: time, expiresAt: new Date(time.getTime() + 7 * 86400_000) };
      const title = await repository.transaction(canvasId, async (tx) => {
        const project = await owned(tx, actor);
        if (!(await tx.takeInviteQuota(actor.userId, time))) return fail("rate_limited");
        if ((await tx.listInvitations()).some((i) => i.email === invitation.email && (i.status === "sending" || i.status === "pending") && i.expiresAt > time)) return fail("invitation_unavailable");
        await tx.saveInvitation(invitation); return project.title;
      });
      const url = new URL("/app/canvas", appUrl);
      url.searchParams.set("invitation", invitation._id.toHexString()); url.searchParams.set("token", token);
      const deliver = async () => {
        let sent = false;
        try {
          sent = await sendMail({ to: invitation.email, subject: "Scro canvas invitation", text: `You are invited to edit ${title}. Sign in or register, then explicitly accept: ${url.href}`, html: `<p>You are invited to edit <strong>${escapeHtml(title)}</strong>.</p><p><a href="${escapeHtml(url.href)}">Sign in or register to accept</a></p>` });
        } catch { /* Delivery errors never expose SMTP or account details. */ }
        const final = await repository.transaction(canvasId, async (tx) => {
          await owned(tx, actor);
          const current = (await tx.listInvitations()).find((i) => i._id.equals(invitation._id));
          // Revocation wins over a late SMTP response.
          if (!current || current.status !== "sending") return null;
          current.status = sent ? "pending" : "send_failed"; current.updatedAt = now();
          await tx.saveInvitation(current); return current;
        });
        if (!sent && !scheduleDelivery) return fail("delivery_failed");
        return final;
      };
      if (scheduleDelivery) {
        scheduleDelivery(async () => { await deliver(); });
        return dto(invitation);
      }
      const final = await deliver();
      if (!final) return fail("invitation_unavailable");
      return dto(final);
    },
    async revoke(actor: CanvasSharingIdentity, canvasId: string, invitationId: string): Promise<void> {
      validId(canvasId); validId(invitationId);
      await repository.transaction(canvasId, async (tx) => {
        await owned(tx, actor);
        const invitation = (await tx.listInvitations()).find((i) => i._id.toHexString() === invitationId);
        if (!invitation) return fail("invitation_unavailable");
        // Revoking an accepted invitation also withdraws the membership atomically.
        if (invitation.acceptedUserId) {
          const project = await tx.getProject();
          await tx.saveEditors((project?.editorUserIds ?? []).filter((id) => id !== invitation.acceptedUserId));
          const all = await tx.listInvitations();
          const emails = new Set(all.filter((item) => item.acceptedUserId === invitation.acceptedUserId).map((item) => item.email));
          for (const other of all) {
            if (other.acceptedUserId === invitation.acceptedUserId || emails.has(other.email)) { other.status = "revoked"; other.updatedAt = now(); await tx.saveInvitation(other); }
          }
        }
        invitation.status = "revoked"; invitation.updatedAt = now(); await tx.saveInvitation(invitation);
      });
    },
    async remove(actor: CanvasSharingIdentity, canvasId: string, userId: string): Promise<void> {
      validId(canvasId);
      if (!userId || userId.length > 128) return fail("invalid_input");
      await repository.transaction(canvasId, async (tx) => {
        const project = await owned(tx, actor);
        if (userId === project.clerkUserId) return fail("invalid_input");
        await tx.saveEditors((project.editorUserIds ?? []).filter((id) => id !== userId));
        const all = await tx.listInvitations();
        const emails = new Set(all.filter((i) => i.acceptedUserId === userId).map((i) => i.email));
        // Invalidate every older accepted/pending grant for this identity in the same transaction.
        for (const i of all) if (i.acceptedUserId === userId || emails.has(i.email)) {
          i.status = "revoked"; i.updatedAt = now(); await tx.saveInvitation(i);
        }
      });
    },
    async listPending(actor: CanvasSharingIdentity): Promise<PendingCanvasInvitationDto[]> {
      const email = verifiedEmail(actor);
      const invitations = await repository.pendingForEmail(email, now());
      const visible: PendingCanvasInvitationDto[] = [];
      for (const i of invitations) await repository.read(i.canvasId.toHexString(), async (tx) => {
        if (await tx.getProject()) {
          const value = dto(i);
          visible.push({ id: value.id, canvasId: value.canvasId, status: value.status, createdAt: value.createdAt, expiresAt: value.expiresAt });
        }
      });
      return visible;
    },
    async respond(actor: CanvasSharingIdentity, invitationId: string, response: "accept" | "decline", token?: string): Promise<CanvasInvitationResponseDto> {
      const email = verifiedEmail(actor); validId(invitationId);
      if (response !== "accept" && response !== "decline") return fail("invalid_input");
      if (token !== undefined && (typeof token !== "string" || token.length > 128)) return fail("invalid_input");
      const initial = await repository.findInvitation(invitationId);
      if (!initial || initial.email !== email) return fail("invitation_unavailable");
      return repository.transaction(initial.canvasId.toHexString(), async (tx) => {
        const project = await tx.getProject();
        const i = (await tx.listInvitations()).find((item) => item._id.toHexString() === invitationId);
        if (!project || !i || i.email !== email) return fail("invitation_unavailable");
        if (token !== undefined && !timingSafeEqual(Buffer.from(hash(token), "hex"), Buffer.from(i.tokenHash, "hex"))) return fail("invitation_unavailable");
        if (i.status === "accepted" && response === "accept" && i.acceptedUserId === actor.userId && canvasRole(project, actor.userId) !== null) return { canvasId: initial.canvasId.toHexString(), status: "accepted" };
        if (i.status === "declined" && response === "decline") return { canvasId: initial.canvasId.toHexString(), status: "declined" };
        if (i.status !== "pending" || i.expiresAt <= now()) return fail("invitation_unavailable");
        i.status = response === "accept" ? "accepted" : "declined"; i.updatedAt = now();
        if (response === "accept") {
          i.acceptedUserId = actor.userId;
          if (project.clerkUserId !== actor.userId) await tx.saveEditors([...new Set([...(project.editorUserIds ?? []), actor.userId])]);
        }
        await tx.saveInvitation(i);
        return { canvasId: initial.canvasId.toHexString(), status: i.status };
      });
    },
  };
}
