// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasInviteForm } from "./canvas-invite-form";

test("invite form announces creation and prevents edits while submitting", () => {
  const html = renderToStaticMarkup(<CanvasInviteForm isZh busy email="editor@example.com" onEmail={() => {}} onSubmit={() => {}} />);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /正在建立邀請/);
  assert.match(html, /animate-spin/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
});

test("idle invite form allows retry without a loading indicator", () => {
  const html = renderToStaticMarkup(<CanvasInviteForm isZh={false} busy={false} email="editor@example.com" onEmail={() => {}} onSubmit={() => {}} />);
  assert.match(html, /Invite editor/);
  assert.doesNotMatch(html, /disabled=""|animate-spin/);
});
