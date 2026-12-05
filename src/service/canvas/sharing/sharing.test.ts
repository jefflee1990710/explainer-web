import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectId } from "mongodb";
import * as access from "./access";
import * as sharing from "./service";
import type { CanvasProject } from "@/model/canvas";
import type { CanvasInvitation } from "@/model/canvas-sharing";
import type { SharingRepository, SharingTransaction } from "./repository";

const canvasId = "507f1f77bcf86cd799439011";
const owner = { userId: "owner", email: "owner@example.com", emailVerified: true };
const editor = { userId: "editor", email: "EDITOR@example.com", emailVerified: true };

// A serialized in-memory transaction double: no Mongo, Firebase or SMTP network calls.
function fixture(scheduleDelivery?: (work: () => Promise<void>) => void) {
  const project: CanvasProject = { _id: new ObjectId(canvasId), clerkUserId: "owner", title: '<img src=x onerror="alert(1)">', viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [], createdAt: new Date(), updatedAt: new Date() };
  const invitations = new Map<string, CanvasInvitation>();
  let count = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const tx: SharingTransaction = {
    getProject: async () => structuredClone(project),
    saveEditors: async (ids) => { project.editorUserIds = [...ids]; },
    listInvitations: async () => [...invitations.values()].map((i) => ({ ...i })),
    saveInvitation: async (i) => { invitations.set(i._id.toHexString(), { ...i }); },
    takeInviteQuota: async () => ++count <= 20,
  };
  const repository: SharingRepository = {
    findInvitation: async (id) => invitations.get(id) ?? null,
    read: async (_id, callback) => callback(tx),
    transaction: async (_id, callback) => {
      const next = queue.then(async () => {
        const before = [...invitations.entries()];
        const ids = project.editorUserIds;
        const oldCount = count;
        try { return await callback(tx); } catch (error) {
          invitations.clear(); before.forEach(([k, v]) => invitations.set(k, v));
          project.editorUserIds = ids; count = oldCount; throw error;
        }
      });
      queue = next.catch(() => {});
      return next;
    },
    pendingForEmail: async (email, now) => [...invitations.values()].filter((i) => i.email === email && i.status === "pending" && i.expiresAt > now),
  };
  let now = new Date("2026-12-02T10:00:00Z");
  let sent: { to: string; html: string; text: string } | undefined;
  let delivery: boolean | Error = true;
  const service = sharing.createCanvasSharingService({ repository, now: () => now,
    appUrl: "https://scro.io", scheduleDelivery, sendMail: async (mail) => { sent = mail; if (delivery instanceof Error) throw delivery; return delivery; } });
  return { service, project, invitations, get sent() { return sent; }, advance: () => { now = new Date("2026-12-10T10:00:00Z"); }, failMail: (value: boolean | Error) => { delivery = value; } };
}

test("background invitation returns before SMTP and settles after delivery", async () => {
  const tasks: (() => Promise<void>)[] = [];
  const f = fixture((work) => { tasks.push(work); });
  const invite = await f.service.invite(owner, canvasId, editor.email);
  assert.equal(invite.status, "sending");
  assert.equal(f.sent, undefined);
  await assert.rejects(f.service.respond(editor, invite.id, "accept"));
  await tasks[0]();
  assert.equal(f.invitations.get(invite.id)?.status, "pending");
  await f.service.respond(editor, invite.id, "accept");
  assert.deepEqual(f.project.editorUserIds, ["editor"]);
});

test("background SMTP failure stays visible and allows a fresh invitation", async () => {
  for (const failure of [false, new Error("smtp rejected")]) {
    const tasks: (() => Promise<void>)[] = [];
    const f = fixture((work) => { tasks.push(work); });
    f.failMail(failure);
    const invite = await f.service.invite(owner, canvasId, editor.email);
    await tasks[0]();
    assert.equal(f.invitations.get(invite.id)?.status, "send_failed");
    const view = await f.service.get(owner, canvasId);
    assert.ok(view.role === "owner" && view.invitations.some((i) => i.id === invite.id && i.status === "send_failed"));
    await assert.rejects(f.service.respond(editor, invite.id, "accept"));
    const retry = await f.service.invite(owner, canvasId, editor.email);
    assert.notEqual(retry.id, invite.id);
  }
});

test("background completion does not resurrect a revoked invitation", async () => {
  const tasks: (() => Promise<void>)[] = [];
  const f = fixture((work) => { tasks.push(work); });
  const invite = await f.service.invite(owner, canvasId, editor.email);
  await f.service.revoke(owner, canvasId, invite.id);
  await tasks[0]();
  assert.equal(f.invitations.get(invite.id)?.status, "revoked");
});

test("pure access grants only owner or accepted editor; owner wins", () => {
  assert.equal(typeof access.canvasRole, "function");
  assert.deepEqual(access.canvasMemberFilter("e"), { $or: [{ clerkUserId: "e" }, { editorUserIds: "e" }] });
  assert.equal(access.canvasRole({ clerkUserId: "o", editorUserIds: ["e", "o"] }, "o"), "owner");
  assert.equal(access.canvasRole({ clerkUserId: "o", editorUserIds: ["e"] }, "e"), "editor");
  assert.equal(access.canAccessCanvas({ clerkUserId: "o" }, "e"), false);
  assert.equal(access.canAccessCanvas(null, "e"), false);
});

test("invite stores only token hash, escapes HTML, pending does not grant access", async () => {
  assert.equal(typeof sharing.createCanvasSharingService, "function");
  const f = fixture();
  const result = await f.service.invite(owner, canvasId, " EDITOR@example.com ");
  assert.equal(result.status, "pending");
  assert.equal(f.project.editorUserIds?.length ?? 0, 0);
  assert.equal(f.sent?.to, "editor@example.com");
  assert.ok(f.sent?.html.includes("&lt;img"));
  assert.ok(!f.sent?.html.includes("<img"));
  const token = new URL(f.sent!.text.match(/https:\/\/\S+/)![0]).searchParams.get("token")!;
  const saved = [...f.invitations.values()][0];
  assert.match(saved.tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(saved.tokenHash, token);
  assert.ok(!JSON.stringify(saved).includes(token));
});

test("only verified matching email can explicitly accept, repeat is idempotent", async () => {
  const f = fixture(); const invite = await f.service.invite(owner, canvasId, editor.email);
  await assert.rejects(f.service.respond({ ...editor, emailVerified: false }, invite.id, "accept"));
  await assert.rejects(f.service.respond({ ...editor, email: "other@example.com" }, invite.id, "accept"));
  assert.deepEqual(f.project.editorUserIds ?? [], []);
  await f.service.respond(editor, invite.id, "accept");
  await f.service.respond(editor, invite.id, "accept");
  assert.deepEqual(f.project.editorUserIds, ["editor"]);
  await assert.rejects(f.service.respond({ ...editor, userId: "different" }, invite.id, "accept"));
});

test("expiry, decline and revocation never allow acceptance", async () => {
  for (const mode of ["expire", "decline", "revoke"] as const) {
    const f = fixture(); const invite = await f.service.invite(owner, canvasId, editor.email);
    if (mode === "expire") f.advance();
    if (mode === "decline") await f.service.respond(editor, invite.id, "decline");
    if (mode === "revoke") await f.service.revoke(owner, canvasId, invite.id);
    await assert.rejects(f.service.respond(editor, invite.id, "accept"));
    assert.deepEqual(f.project.editorUserIds ?? [], []);
  }
});

test("removed editor cannot use an old accepted invite to rejoin", async () => {
  const f = fixture(); const invite = await f.service.invite(owner, canvasId, editor.email);
  await f.service.respond(editor, invite.id, "accept");
  await f.service.remove(owner, canvasId, "editor");
  await assert.rejects(f.service.respond(editor, invite.id, "accept"));
  assert.deepEqual(f.project.editorUserIds, []);
});

test("owner-only management and private editor membership view", async () => {
  const f = fixture(); const invite = await f.service.invite(owner, canvasId, editor.email);
  await f.service.respond(editor, invite.id, "accept");
  await assert.rejects(f.service.invite(editor, canvasId, "other@example.com"));
  await assert.rejects(f.service.revoke(editor, canvasId, invite.id));
  await assert.rejects(f.service.remove(editor, canvasId, "owner"));
  await assert.rejects(f.service.get({ ...owner, userId: "outsider" }, canvasId));
  const ownerView = await f.service.get(owner, canvasId);
  assert.equal(ownerView.role, 'owner');
  if (ownerView.role === 'owner') assert.deepEqual(ownerView.editors, [{userId:'editor',email:'editor@example.com'}]);
  const view = await f.service.get(editor, canvasId);
  assert.equal(view.role, "editor"); assert.equal(view.editorCount, 1);
  assert.ok(!("editors" in view)); assert.ok(!("invitations" in view));
  assert.ok(!JSON.stringify(view).includes("example.com"));
});

test("failed SMTP is reported and token stays unusable", async () => {
  for (const failure of [false, new Error("smtp rejected")] ) {
    const f = fixture(); f.failMail(failure);
    await assert.rejects(f.service.invite(owner, canvasId, editor.email), /delivery_failed/);
    const invite = [...f.invitations.values()][0];
    assert.equal(invite.status, "send_failed");
    await assert.rejects(f.service.respond(editor, invite._id.toHexString(), "accept"));
  }
});

test("pending list is verified-email scoped and failed mail is absent", async () => {
  const f = fixture(); await f.service.invite(owner, canvasId, editor.email);
  assert.equal((await f.service.listPending(editor)).length, 1);
  assert.equal((await f.service.listPending({ ...editor, email: "else@example.com" })).length, 0);
  await assert.rejects(f.service.listPending({ ...editor, emailVerified: false }));
});

test("owner rate limit bounds repeated delivery across requests", async () => {
  const f = fixture();
  for (let i = 0; i < 20; i++) await f.service.invite(owner, canvasId, `e${i}@example.com`);
  await assert.rejects(f.service.invite(owner, canvasId, "overflow@example.com"), /rate_limited/);
  assert.equal(f.invitations.size, 20);
});

test("revoking an accepted grant also invalidates older pending invitations for that member", async () => {
  const f = fixture(); const accepted = await f.service.invite(owner, canvasId, editor.email);
  await f.service.respond(editor, accepted.id, "accept");
  const pending = await f.service.invite(owner, canvasId, editor.email);
  await f.service.revoke(owner, canvasId, accepted.id);
  await assert.rejects(f.service.respond(editor, pending.id, "accept"));
  assert.deepEqual(f.project.editorUserIds, []);
});

test("concurrent accept/remove cannot resurrect a removed membership", async () => {
  const f = fixture(); const invite = await f.service.invite(owner, canvasId, editor.email);
  await f.service.respond(editor, invite.id, "accept");
  await Promise.allSettled([f.service.remove(owner, canvasId, "editor"), f.service.respond(editor, invite.id, "accept")]);
  assert.deepEqual(f.project.editorUserIds, []);
});
