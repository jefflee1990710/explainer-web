# Canvas save hotfix and checkpoint

- Production logs: POST /app/canvas failed Zod validation for null status, lastJobId, lastError and lastCostUsd.
- Reproduction: BSON serialization of explicit undefined node-data properties yields null. Existing schema only normalized three settings properties.
- Fix: normalize top-level null optional node-data properties, preserving nested toolParams values and strict non-null validation; do not restore unset execution receipts in shared commits.
- Regression: BSON round-trip test failed before fix and passed after fix.
- Verification: 25 focused tests passed; `npx tsc --noEmit` and `git diff --check` passed.
- Full suite: 2843 passed, 8 failed. Existing failures: text-model-picker rates; sequence-broll drawer; AppShell/director-dock configuration source expectation; UX classifier; canvas-agent user-updates model availability; director isolation documentation; reference-sheet references; USD billing source expectation.
- Collaboration checkpoint: Ably/Yjs dependencies, text helper, presence scaffolding and category accents only. Realtime endpoint defaults disabled (`CANVAS_REALTIME_ENABLED` must equal `1`). Do not enable until durable text synchronization, revocation, cursor rendering and integration tests are complete. No Ably credentials configured.
- Production browser save after deployment remains to be verified.
