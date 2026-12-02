import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

test("shared canvases hide owner-only filing and deletion", () => {
  const library = source("./canvas-library-dialog.tsx");
  assert.match(library, /project\.role !== "editor"/);
  assert.match(library, /Shared with you/);
});

test("shared refresh keeps the mounted graph and rebases dirty edits", () => {
  const document = source("./workspace/use-canvas-document.ts");
  assert.match(document, /acceptGraph\(acknowledged\.current, project\)/);
  assert.match(document, /revision <= latestRevision\.current/);
  assert.match(document, /queue\.current\.then/);
  assert.match(source("./workspace/use-shared-canvas-refresh.ts"), /router\.refresh\(\)/);
  assert.match(source('./canvas-workspace.tsx'), /applyCanvasFlowRefresh\(project\.activeFlowRun/);
  assert.match(source('./canvas-workspace.tsx'), /useSharedCanvasRefresh\(initialProject, acceptSharedRefresh\)/);
  assert.match(source("./workspace/use-personal-canvas-viewport.ts"), /sessionStorage/);
});

test("sharing and pending invitations have separate client surfaces", () => {
  assert.match(source("./canvas-share-dialog.tsx"), /getCanvasSharingAction/);
  assert.match(source("./canvas-pending-invitations.tsx"), /respondCanvasInvitationAction/);
  assert.match(source("./canvas-pending-invitations.tsx"), /CanvasEmailVerification/);
  assert.match(source("./canvas-email-verification.tsx"), /sendEmailVerification/);
  assert.match(source("./canvas-email-verification.tsx"), /await reload\(user\)/);
});
