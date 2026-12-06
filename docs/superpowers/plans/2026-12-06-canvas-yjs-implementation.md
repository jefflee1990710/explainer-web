# Canvas Yjs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** Simultaneous prompt editing and distinct colored collaborator cursors with durable authenticated saves.

**Architecture:** Mongo owns durable graph and Yjs text snapshots; clients send text updates through authenticated HTTP, and Ably carries server-accepted changes and ephemeral presence. Text state is scoped by node/field/generation to prevent deleted-node updates from resurrecting content. Existing graph writers must participate in text projection before enabling collaboration.

**Tech Stack:** Next.js, Firebase, MongoDB, Ably, Yjs, React Flow.

**Spec:** `2026-12-06-canvas-realtime-collaboration-proposal.md`, amended by user approval of same-field character-level editing and Ably.

## Global Constraints
- Default disabled until authorization/revocation and durable projection gates pass.
- Keep node-category colors separate from person identity colors; retain individual viewports.
- No credentials in client bundles, docs, or git.
- Preserve existing uncommitted work and existing execution/charging authority.

## Review Focus
- IME composition and remote edits must not discard composed text.
- Duplicate/reordered Yjs updates converge, including after reload.
- Concurrent initializations must share a single seed, not duplicate initial text.
- Removed members cannot continue receiving future text/graph events.
- Legacy saves and job writers must not overwrite newer Yjs text projection.

### Task 1: Durable text merge boundary
Files: `src/service/canvas/core/collaborative-text-state.ts` and adjacent tests.
Interface: `createTextState(value: string): Uint8Array`; `mergeTextState(state: Uint8Array, update: Uint8Array): { state: Uint8Array; value: string }`.
- [ ] Write tests: persisted seed shared by two authors; duplicate updates; reload and late updates; reject updates touching non-prompt roots.
- [ ] Run tests and verify intended failure.
- [ ] Implement single named Y.Text root with input/document size limits and deterministic validation.
- [ ] Run focused tests and TypeScript.

### Task 2: Atomic storage and graph integration
Files: new collaboration model/DAO/service, graph-edit use case, canvas actions and server writer inventory.
- [ ] Inventory graph and job writers; record how each handles text projections.
- [ ] Test concurrent initialization, CAS retry, removed node, membership revocation, stale ordinary save, and duplicate update delivery.
- [ ] Implement single-transaction snapshot/projection/outbox updates with authenticated node+field validation.
- [ ] Add authorized snapshot/update endpoints and provider adapter; clients cannot publish authoritative commits.
- [ ] Verify transactional and authorization tests before enabling any endpoint.

### Task 3: Cursor presence and identity
Files: presence hook/schema, cursor overlay, workspace, token endpoint.
- [ ] Test flow coordinates at different zooms, deterministic collision-resolved colors, stale cursor expiry, hidden tab and reconnect behavior.
- [ ] Bind server identity and enforce room epoch cutover on membership removal.
- [ ] Render noninteractive named cursors and participant avatars; separate connection/save state.
- [ ] Verify with two independent browser sessions using configured Ably credentials.

### Task 4: Live prompt binding
Files: prompt editor dialog, composed text field, node text context, document hook.
- [ ] Test concurrent typing, relative selection positions, IME, stale snapshots, and unmount/reopen.
- [ ] Connect persisted seed and accepted updates to one client Y.Doc per field generation.
- [ ] Change live dialog to Close/Done (already shared edits cannot be cancelled); preserve legacy dialog behavior when disabled.
- [ ] Route graph projection through existing rebase queue without autosave echo.

### Task 5: Recovery and rollout
- [ ] Test offline pending replay, lost HTTP acknowledgement, outbox delivery failure, deployment/reconnect, and revocation.
- [ ] Run focused and full app suites; inspect regression failures separately.
- [ ] Configure isolated Preview Ably app and credentials; verify 2/5/10 clients and server-generated graph updates.
- [ ] Enable production only after all gates, with flag-based fallback.

## Progress
- Vercel Production, Preview and Development now have ABLY_API_KEY, isolated scro-{environment} namespaces and CANVAS_REALTIME_ENABLED=0. No redeployment of these settings yet.
- Added plain-text Yjs persistence codec; 4 codec/replacement tests pass, including duplicate delivery and invalid roots. TypeScript passes.
- Added unexposed-by-flag text endpoint, transactional storage prototype and cursor renderer. These remain incomplete: writer coordination, database concurrency tests, named identities, revocation and client binding are not complete. Do not enable production.
- Previous checkpoint: dependencies/text replacement helper complete, presence scaffold unconnected, production flag disabled.
- Saving hotfix deployed successfully; `www.scro.io` resolves to Ready deployment `dpl_8DPWpYV3oZTc5gRePVMPZ5UisGJ6`.
