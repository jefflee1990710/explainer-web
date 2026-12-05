# Canvas Sharing Feedback Implementation Plan

> Execute inline using executing-plans; no delegation.

**Goal:** Return before SMTP delivery, expose invitation progress, and stop accidental canvas history swipes.
**Architecture:** Inject an `after` scheduler into the existing sharing service. Keep invitation state changes transactional. Install a canvas-scoped wheel guard with root overscroll cleanup.
**Tech Stack:** Next.js, React, TypeScript, node:test, jsdom.
**Spec:** `docs/superpowers/specs/2026-12-06-canvas-sharing-feedback-design.md`

## Constraints / review focus
- Never report SMTP success before delivery; retain token privacy, owner authorization and quota.
- Background completion must not resurrect revoked invitations.
- Failed invitations remain visible and retryable; no duplicate submitting.
- Preserve pinch, nested scroll controls and gesture propagation; restore document styles on exit.
- Do not modify existing user changes in AGENTS.md or deploy automatically.

## Tasks
- [x] Add deferred delivery tests (returns before SMTP, settles success/failure, revocation race); run red.
- [x] Add scheduler injection and Server Action `after` wiring; run sharing tests.
- [x] Add dialog loading, truthful toast, polling and failed retry presentation; verify focused tests/lint.
- [x] Add DOM wheel-guard tests (cancel horizontal, keep propagation/pinch/nested scroll, cleanup); run red then implement and mount guard.
- [x] Run focused tests, changed-file ESLint, TypeScript and app suite; record limitations/failures.

## Verification / execution record
- Inline implementation; no commits, deployment, dependency reinstall, or changes to user-owned AGENTS.md.
- Existing native esbuild install is x64 while Node runs arm64. Tests ran with `ESBUILD_BINARY_PATH="$PWD/node_modules/@esbuild/darwin-x64/bin/esbuild"` without changing dependencies.
- Focused tests: 24 passed. `npx tsc --noEmit`: passed. Changed-file lint passed except the existing `canvas-workspace.tsx` set-state-in-effect error, independently reproduced from HEAD. `git diff --check`: passed.
- Full app suite: 2836 passed / 11 failed. Failing files: `nodes/text-model-picker.test.ts` (dated price), `timeline/sequence-broll-ui.test.tsx` (textarea instance), `director-dock-config.test.ts` (AppShell source expectation), `analytics/ux-classifier.test.ts` (credit threshold), `canvas-agent/user-updates.test.ts` (retired Seedream Lite), `director/rules/rules.test.ts` (AGENTS text), `higgsfield/reference-sheet.test.ts` (reference count), `mcp/usd-billing.test.ts` (price), `style/deplastic-metrics.test.ts` (3 WASM out-of-memory failures). These files were not changed.
- Self-review: checked invitation authorization, token privacy, failed-delivery visibility, revoked state preservation, wheel propagation and style cleanup. No independent reviewer used.
- Remaining manual validation: real macOS browser history swipe, SMTP delivery and Vercel after execution. No claim of durable background retries; after is bounded by Vercel execution lifetime.
