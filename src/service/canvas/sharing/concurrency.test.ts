import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasProject } from "@/model/canvas";
import type { CanvasInvitation } from "@/model/canvas-sharing";
import { createCanvasSharingService } from "./service";
import type { SharingRepository, SharingTransaction } from "./repository";

// Gate email completion while using real invitation state transitions.
function setup() {
  const id = "507f1f77bcf86cd799439011";
  const owner = { userId: "owner", email: "owner@example.com", emailVerified: true };
  const editor = { userId: "editor", email: "editor@example.com", emailVerified: true };
  const project: CanvasProject = { _id: new ObjectId(id), clerkUserId: owner.userId, title: "Test", viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [], createdAt: new Date(), updatedAt: new Date() };
  const invitations = new Map<string, CanvasInvitation>();
  let finishMail!: (value: boolean) => void;
  let signalMail!: () => void;
  const mailStarted = new Promise<void>((resolve) => { signalMail = resolve; });
  const mailFinished = new Promise<boolean>((resolve) => { finishMail = resolve; });
  const tx: SharingTransaction = { getProject: async () => project, saveEditors: async (ids) => { project.editorUserIds = ids; }, listInvitations: async () => [...invitations.values()], saveInvitation: async (i) => { invitations.set(i._id.toHexString(), i); }, takeInviteQuota: async () => true };
  const repository: SharingRepository = { read: async (_id, work) => work(tx), transaction: async (_id, work) => work(tx), findInvitation: async (id) => invitations.get(id) ?? null, pendingForEmail: async () => [] };
  const service = createCanvasSharingService({ repository, now: () => new Date("2026-12-02"), appUrl: "https://scro.io", sendMail: async () => { signalMail(); return mailFinished; } });
  return { id, owner, editor, project, invitations, service, finishMail: (v: boolean) => finishMail(v), mailStarted };
}

test("revocation while SMTP is in flight cannot reactivate or accept invitation", async () => {
  const f = setup();
  const sending = f.service.invite(f.owner, f.id, f.editor.email);
  await f.mailStarted;
  const invitationId = [...f.invitations.keys()][0];
  await assert.rejects(f.service.respond(f.editor, invitationId, "accept"));
  await f.service.revoke(f.owner, f.id, invitationId);
  f.finishMail(true);
  await assert.rejects(sending, /invitation_unavailable/);
  await assert.rejects(f.service.respond(f.editor, invitationId, "accept"));
  assert.equal(f.invitations.get(invitationId)?.status, "revoked");
  assert.deepEqual(f.project.editorUserIds ?? [], []);
});

test("provided link token must match; matching verified user may accept from inbox without token", async () => {
  const f = setup(); const sending = f.service.invite(f.owner, f.id, f.editor.email);
  await f.mailStarted; f.finishMail(true); const invitation = await sending;
  await assert.rejects(f.service.respond(f.editor, invitation.id, "accept", "forged-token"));
  assert.deepEqual(f.project.editorUserIds ?? [], []);
  await f.service.respond(f.editor, invitation.id, "accept");
  assert.deepEqual(f.project.editorUserIds, ["editor"]);
});

test("owner self-invitation acceptance remains idempotent without editor duplication", async () => {
  const f = setup(); const sending = f.service.invite(f.owner, f.id, f.owner.email);
  await f.mailStarted; f.finishMail(true); const invitation = await sending;
  await f.service.respond(f.owner, invitation.id, "accept");
  await f.service.respond(f.owner, invitation.id, "accept");
  assert.deepEqual(f.project.editorUserIds ?? [], []);
});
