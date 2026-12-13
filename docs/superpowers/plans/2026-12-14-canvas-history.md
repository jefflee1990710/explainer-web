# Canvas Phase 1 version history

Approved scope: automatic successful-content revisions, member-only paginated history and field-level details, fourth right-rail drawer. No restore, preview or comparison. Preserve 800 ms autosave.

1. Add focused failing tests for stable safe projection, field differences, transactional baseline/ordering/no-op and permission checks.
2. Add model and shared Mongo transaction writer. Persist baseline V1 plus actual changes in canvas_revisions, using deterministic unique IDs and a per-project sequence in the same transaction. Reuse existing sessions.
3. Integrate graph CAS, collaborative text, legacy saves/rename/healing and successful output writebacks; inspect other final graph writers.
4. Add authenticated summary/detail actions, 20-row cursor pagination and safe serialized projection.
5. Add localized accessible History drawer using existing rail and drawer styling, lazy details, refresh, loading/error/empty/Escape handling.
6. Run focused tests, graph-edit/shared-graph/canvas-sharing-ui regressions, typecheck and relevant checks. Report deployment requirement: Mongo replica set/sharded transaction support. Do not touch live data or Git state.
