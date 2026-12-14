---
id: "83a14a26-3a10-4def-bd36-d67b82290855"
name: "Scro Users, Plans, and Credit"
description: "Generate a Markdown report for the authorized requester with every registered Scro user, their current subscription plan, and their remaining USD credit. Saving the harness does not query live data."
scope: project
workspaceId: "/Users/jefflee/.mentalok-work/projects/2eoZ70X7"
inputs: []
---

## Scro Users, Plans, and Credit

Run these steps only when the harness executes. Deliver the Markdown report directly to the authorized requester in the current run. Never email or upload the results.

1. **Check access and verify the app's rules.** Confirm that the requester is authorized to receive this report and that the configured Scro environment is available through approved read-only MongoDB access. Use the app's `users` collection and only approved sources for subscription, plan, and credit data. Identify the environment using approved metadata and record the report timestamp in UTC. Review `src/model/user.ts`, `src/dao/users.ts`, `src/presentation/api/v1/billing/route.ts`, `src/service/billing/credits`, `src/service/billing/credit-balance`, and `src/service/billing/plans` before querying. Check that any helper you execute is read-only on the path you will use. If authorization or a required source is unavailable, return a source-unavailable outcome that identifies the failed check without exposing credentials, connection details, or user data. Never invent records or run migrations or billing mutations.

2. **Read users and reconcile billing in bounded batches.** Include every record in the app's `users` collection. Use the registration field defined by the app. Sort newest registration first with `_id` descending as the stable tie-breaker. Page through the full ordering with bounded reads that handle equal, missing, or legacy registration values without skipping or duplicating records. Use `_id` only internally for ordering, joins, and validation. Project the minimum fields required for the report and its verified billing logic. Use a consistent read view where the approved access supports it.

   1. Follow the billing route's `getActiveSubscription` selection and `isSubscriptionActive` semantics. Batch joins when they preserve the same selection and activity checks for each user. Resolve known plan names through `PLANS` and show the plan ID if it has no known name. Show `No active plan` when a successful lookup verifies an inactive or absent plan. Show `Unavailable` when an individual lookup fails.
   2. Calculate remaining credit using `resolveUserUsdBalance` or a verified equivalent that preserves the legacy fallback. Never add bonus balance a second time or substitute the monthly limit. Format USD with up to four decimal places and preserve an actual zero, for example `0.00`. Show `Unavailable` when an individual balance cannot be resolved. Account for individual billing failures in the report without exposing internal identifiers. If a required source becomes unavailable or user retrieval fails before completion, report that outcome and identify any partial counts as partial.

3. **Validate coverage and print.** Confirm that pagination completed, that each retrieved `_id` appears once and in the required order, and that the number of rendered rows equals the count of retrieved records. Compare against the collection count from the same read view when available. Resolve discrepancies through authorized reads before claiming completeness. Print the report timestamp in UTC, the environment, and the total number of users. Format registration timestamps in UTC and use `Unavailable` for missing or unreadable timestamps. Render names, emails, and other stored values as literal Markdown table text so they cannot add columns, rows, links, or markup. Limit each row to the five columns below. Never expose payment identifiers, credentials, internal record IDs, or extra identity fields.

   ```markdown
   | Name | Email | Registered (UTC) | Subscription plan | Remaining credit (USD) |
   | --- | --- | --- | --- | --- |
   ```

   1. Continue with repeated table headers and visible progress such as `Rows 1–100 of 240` when delivery requires multiple sections. Deliver every row directly when the run output can carry it. For an empty collection, show the total of zero and the header-only table.
   2. If output limits prevent direct delivery of every row, use an approved local destination only when necessary. Create a complete Markdown table artifact there, read it back, and verify its header, row count, ordering, and coverage before reporting success. Give the requester a usable local reference and state how many rows were displayed and how many the artifact contains. If no approved local destination is available or verification fails, state exactly what was delivered and what remains unavailable. Never silently truncate the report or claim complete delivery without verification.

```mermaid
flowchart TD
    input[Start report] --> report
    subgraph report[Check access, reconcile records, and print report]
        check[Check authorization and source access]
        reconcile[Read and reconcile user and billing data]
        validate[Validate row count and print]
        unavailable[Report unavailable access or source]
        check -->|Available| reconcile
        check -->|Unavailable| unavailable
        reconcile -->|Retrieval complete| validate
        reconcile -->|Required source unavailable| unavailable
    end
    report --> output[Return report or status]
```

```mentalok-graph
{
  "nodes": [
    {
      "id": "input",
      "label": "Start report",
      "type": "input",
      "config": {}
    },
    {
      "id": "report",
      "label": "Check access, reconcile records, and print report",
      "type": "agent",
      "config": {
        "prompt": "## Scro Users, Plans, and Credit\n\nRun these steps only when the harness executes. Deliver the Markdown report directly to the authorized requester in the current run. Never email or upload the results.\n\n1. **Check access and verify the app's rules.** Confirm that the requester is authorized to receive this report and that the configured Scro environment is available through approved read-only MongoDB access. Use the app's `users` collection and only approved sources for subscription, plan, and credit data. Identify the environment using approved metadata and record the report timestamp in UTC. Review `src/model/user.ts`, `src/dao/users.ts`, `src/presentation/api/v1/billing/route.ts`, `src/service/billing/credits`, `src/service/billing/credit-balance`, and `src/service/billing/plans` before querying. Check that any helper you execute is read-only on the path you will use. If authorization or a required source is unavailable, return a source-unavailable outcome that identifies the failed check without exposing credentials, connection details, or user data. Never invent records or run migrations or billing mutations.\n\n2. **Read users and reconcile billing in bounded batches.** Include every record in the app's `users` collection. Use the registration field defined by the app. Sort newest registration first with `_id` descending as the stable tie-breaker. Page through the full ordering with bounded reads that handle equal, missing, or legacy registration values without skipping or duplicating records. Use `_id` only internally for ordering, joins, and validation. Project the minimum fields required for the report and its verified billing logic. Use a consistent read view where the approved access supports it.\n\n   1. Follow the billing route's `getActiveSubscription` selection and `isSubscriptionActive` semantics. Batch joins when they preserve the same selection and activity checks for each user. Resolve known plan names through `PLANS` and show the plan ID if it has no known name. Show `No active plan` when a successful lookup verifies an inactive or absent plan. Show `Unavailable` when an individual lookup fails.\n   2. Calculate remaining credit using `resolveUserUsdBalance` or a verified equivalent that preserves the legacy fallback. Never add bonus balance a second time or substitute the monthly limit. Format USD with up to four decimal places and preserve an actual zero, for example `0.00`. Show `Unavailable` when an individual balance cannot be resolved. Account for individual billing failures in the report without exposing internal identifiers. If a required source becomes unavailable or user retrieval fails before completion, report that outcome and identify any partial counts as partial.\n\n3. **Validate coverage and print.** Confirm that pagination completed, that each retrieved `_id` appears once and in the required order, and that the number of rendered rows equals the count of retrieved records. Compare against the collection count from the same read view when available. Resolve discrepancies through authorized reads before claiming completeness. Print the report timestamp in UTC, the environment, and the total number of users. Format registration timestamps in UTC and use `Unavailable` for missing or unreadable timestamps. Render names, emails, and other stored values as literal Markdown table text so they cannot add columns, rows, links, or markup. Limit each row to the five columns below. Never expose payment identifiers, credentials, internal record IDs, or extra identity fields.\n\n   ```markdown\n   | Name | Email | Registered (UTC) | Subscription plan | Remaining credit (USD) |\n   | --- | --- | --- | --- | --- |\n   ```\n\n   1. Continue with repeated table headers and visible progress such as `Rows 1–100 of 240` when delivery requires multiple sections. Deliver every row directly when the run output can carry it. For an empty collection, show the total of zero and the header-only table.\n   2. If output limits prevent direct delivery of every row, use an approved local destination only when necessary. Create a complete Markdown table artifact there, read it back, and verify its header, row count, ordering, and coverage before reporting success. Give the requester a usable local reference and state how many rows were displayed and how many the artifact contains. If no approved local destination is available or verification fails, state exactly what was delivered and what remains unavailable. Never silently truncate the report or claim complete delivery without verification.\n\n```mermaid\nflowchart TD\n    input[Start report] --> report\n    subgraph report[Check access, reconcile records, and print report]\n        check[Check authorization and source access]\n        reconcile[Read and reconcile user and billing data]\n        validate[Validate row count and print]\n        unavailable[Report unavailable access or source]\n        check -->|Available| reconcile\n        check -->|Unavailable| unavailable\n        reconcile -->|Retrieval complete| validate\n        reconcile -->|Required source unavailable| unavailable\n    end\n    report --> output[Return report or status]\n```"
      }
    },
    {
      "id": "output",
      "label": "Return report or status",
      "type": "output",
      "config": {}
    }
  ],
  "edges": [
    {
      "source": "input",
      "sourcePort": "result",
      "target": "report",
      "targetPort": "input"
    },
    {
      "source": "report",
      "sourcePort": "result",
      "target": "output",
      "targetPort": "input"
    }
  ]
}
```
