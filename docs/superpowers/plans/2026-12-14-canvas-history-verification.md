# Canvas history verification and deployment

Implemented: transactional canvas/history writes, lazy baseline V1, deterministic revision IDs and unique canvas/version index, member-checked paginated reads, field diff projection, fourth right-rail History drawer.

Deployment requires MongoDB replica set or sharded cluster with transaction support and permission to create canvas_revisions and its unique {canvasId:1,version:-1} index. The index is created lazily; existing duplicate documents must be resolved before rollout if the collection already exists. No backfill or live database operation was run. Baseline starts when history is first recorded; earlier versions cannot be recovered.

Verification: focused history/graph/shared projects/job ledger/executor/UI structural tests: 60 passed. TypeScript noEmit passed. Core changed-file ESLint passed. Broader canvas-agent run: 225/226 passed; user-updates.test.ts Seedream Lite replacement fails with existing model restrictions. Including canvas-workspace.tsx in lint reports four React hook/compiler errors in existing memoization/effect code at lines 246, 617, 709, 738. No full production build, browser interaction test, or real MongoDB transaction rollback/concurrency test was run. Persistence tests use injected collections and assert session/CAS behavior; they do not prove server rollback.

Security regression test was observed failing for signed URL credentials/nested private conversation fields and passed after filtering. General diff and UI tests were also observed failing before initial implementation. Persistence tests were added after implementation and passed on first run (not a red-green claim).

Remaining review: browser keyboard/focus and refresh behavior; readable localized field names (current UI shows technical field paths), actor display name (current UI shows Firebase UID), strict allowlisting of arbitrary toolParams/settings keys and data size bounds; real MongoDB concurrency/rollback integration coverage. URL query strings/fragments are omitted from history to avoid retaining signed credentials; changes solely in URL query parameters are consequently not versioned.

The existing 800ms AUTOSAVE_DEBOUNCE_MS remains unchanged. No paid API calls, Git mutations, or live data writes were performed.
