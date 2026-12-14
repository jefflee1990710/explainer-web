---
id: "b5d01c72-23cf-48b2-8f41-91be84140f19"
name: "Scro 7-Day Generation Summary"
description: "Query approved Scro application data read-only and print a short Markdown summary in the conversation for a rolling 168-hour job creation window."
scope: project
workspaceId: "/Users/jefflee/.mentalok-work/projects/2eoZ70X7"
inputs:
  - name: "environment_source"
    type: string
    required: false
  - name: "as_of_date"
    type: string
    required: false
---

### Scro 7-Day Generation Summary

Run the steps below only when this harness is executed. Return the Markdown directly to the conversation. Use read-only operations throughout. Skip app startup and any code path that can create indexes, poll or reconcile jobs, regenerate outputs, or write data. Skip artifact creation, downloads, external delivery, and scheduling.

```mermaid
flowchart TD
    I[Optional Run Inputs] --> C
    subgraph A[Collect, Read and Aggregate, Validate and Print]
        C[Collect inputs and trace coverage] --> D{Authorized source available?}
        D -->|Yes| R[Read and aggregate]
        D -->|No| U[Request an authorized source or identify the unavailable source]
        R --> V[Validate and print]
        U --> V
    end
    V --> O[Conversation Summary]
```

1. **Collect inputs and trace coverage.** Read the optional `environment_source` and `as_of_date` fields from the input JSON. Accept an ISO 8601 timestamp with an explicit UTC offset or `Z`. If omitted, capture the current time once at the start of the run. For an invalid timestamp, return a short input error before querying. Normalize the frozen timestamp to UTC and subtract exactly 168 hours. Apply `createdAt >= windowStart` and `createdAt < asOf` to every source, using the field type and precision verified in the schema. Resolve the environment and source from an explicitly selected or already configured authorized read-only source. Treat `environment_source` as a selector for that source. If several eligible sources or environments are configured and no selection is clear, ask which authorized option to use before querying.

   Trace `src/dao/canvas.ts` and `src/model/canvas.ts` for `canvas_jobs`, and `src/dao/generation-jobs.ts` and `src/model/generation-job.ts` for `generationJobs`. Follow active generation entry points and persisted write paths in the repository to identify other active stores, canonical record identities, and confirmed mirrors. Verify Canvas generation semantics against the current tool catalog, persisted metadata, and job creation paths. Use repository inspection to establish coverage without running application code.

2. **Read and aggregate.** Query the authorized read-only source only for stores whose schema and environment you verified. Apply the window in each query and use server-side aggregation with field projection limited to the persisted job identity, `createdAt`, status, and verified classification, tool, model, or mirror fields as needed. Keep raw documents, credentials, prompts, URLs, and user identities out of the conversation. Count each unique persisted job record once by source and status. Exclude retry attempts, outputs, and GA events as counting units. Count confirmed mirrored records once using the verified canonical source and note the attribution. Keep potentially overlapping sources in separate rows and omit a combined total when overlap remains unverified.

   For Canvas, count jobs as generation when supported by verified tool metadata or job semantics. Exclude identified bookkeeping and local editing-only jobs from the generation row. If other records cannot be classified reliably, report a separately labeled Canvas execution count and state whether that count includes the generation subset. If the store lacks reliable generation tags, state the verified scope and avoid presenting the execution count as a generation count. Track query success, failure, and incomplete coverage per source. A complete successful lookup with no matching records yields zero. Failed or incomplete lookups require an explicit coverage label. If no authorized source exists, ask the user to select or provide one without requesting credentials. If a configured source cannot be read, identify it by its safe environment or source label and briefly state what was unavailable. Continue with other authorized sources when possible.

3. **Validate and print.** Map legacy `completed` to Succeeded, `failed` and `nsfw` to Failed/blocked, and `pending`, `submitting`, `queued`, and `in_progress` to Unfinished. Map Canvas `completed` to Succeeded, `failed` to Failed/blocked, and `queued` and `running` to Unfinished. For other verified sources, use their documented status semantics. Bucket missing or unrecognized statuses as Unknown. Reconcile each numeric Jobs count against the sum of its status buckets. If a read is incomplete, identify the affected source and label any reported counts as partial. Use a dash for missing results.

   Print the environment and exact UTC endpoints with the inclusive start and exclusive end. State that the cohort is jobs created during the window and that statuses are as of the run. If `as_of_date` is historical, clarify that it sets the creation window and statuses still reflect what was observed at execution. Show a compact table by source with Jobs, Succeeded, Failed/blocked, and Unfinished. Add Unknown only when a reported row has unknown statuses. Omit rates. When verified labels are available, show up to three most-used tool or model labels ranked by unique generation job count, with source attribution when needed to avoid pooling potentially overlapping sources. End with a one-line data coverage note naming material exclusions, confirmed mirrors, unresolved overlap, and unavailable or incomplete sources as applicable. When no store could be queried, print the window, the environment if known, and the source request or unavailable-source result without a counts table.

```mentalok-graph
{
  "nodes": [
    {
      "id": "input",
      "label": "Optional Run Inputs",
      "type": "input",
      "config": {}
    },
    {
      "id": "summary",
      "label": "Collect, Read and Aggregate, Validate and Print",
      "type": "agent",
      "config": {
        "prompt": "### Scro 7-Day Generation Summary\n\nRun the steps below only when this harness is executed. Return the Markdown directly to the conversation. Use read-only operations throughout. Skip app startup and any code path that can create indexes, poll or reconcile jobs, regenerate outputs, or write data. Skip artifact creation, downloads, external delivery, and scheduling.\n\n```mermaid\nflowchart TD\n    I[Optional Run Inputs] --> C\n    subgraph A[Collect, Read and Aggregate, Validate and Print]\n        C[Collect inputs and trace coverage] --> D{Authorized source available?}\n        D -->|Yes| R[Read and aggregate]\n        D -->|No| U[Request an authorized source or identify the unavailable source]\n        R --> V[Validate and print]\n        U --> V\n    end\n    V --> O[Conversation Summary]\n```\n\n1. **Collect inputs and trace coverage.** Read the optional `environment_source` and `as_of_date` fields from the input JSON. Accept an ISO 8601 timestamp with an explicit UTC offset or `Z`. If omitted, capture the current time once at the start of the run. For an invalid timestamp, return a short input error before querying. Normalize the frozen timestamp to UTC and subtract exactly 168 hours. Apply `createdAt >= windowStart` and `createdAt < asOf` to every source, using the field type and precision verified in the schema. Resolve the environment and source from an explicitly selected or already configured authorized read-only source. Treat `environment_source` as a selector for that source. If several eligible sources or environments are configured and no selection is clear, ask which authorized option to use before querying.\n\n   Trace `src/dao/canvas.ts` and `src/model/canvas.ts` for `canvas_jobs`, and `src/dao/generation-jobs.ts` and `src/model/generation-job.ts` for `generationJobs`. Follow active generation entry points and persisted write paths in the repository to identify other active stores, canonical record identities, and confirmed mirrors. Verify Canvas generation semantics against the current tool catalog, persisted metadata, and job creation paths. Use repository inspection to establish coverage without running application code.\n\n2. **Read and aggregate.** Query the authorized read-only source only for stores whose schema and environment you verified. Apply the window in each query and use server-side aggregation with field projection limited to the persisted job identity, `createdAt`, status, and verified classification, tool, model, or mirror fields as needed. Keep raw documents, credentials, prompts, URLs, and user identities out of the conversation. Count each unique persisted job record once by source and status. Exclude retry attempts, outputs, and GA events as counting units. Count confirmed mirrored records once using the verified canonical source and note the attribution. Keep potentially overlapping sources in separate rows and omit a combined total when overlap remains unverified.\n\n   For Canvas, count jobs as generation when supported by verified tool metadata or job semantics. Exclude identified bookkeeping and local editing-only jobs from the generation row. If other records cannot be classified reliably, report a separately labeled Canvas execution count and state whether that count includes the generation subset. If the store lacks reliable generation tags, state the verified scope and avoid presenting the execution count as a generation count. Track query success, failure, and incomplete coverage per source. A complete successful lookup with no matching records yields zero. Failed or incomplete lookups require an explicit coverage label. If no authorized source exists, ask the user to select or provide one without requesting credentials. If a configured source cannot be read, identify it by its safe environment or source label and briefly state what was unavailable. Continue with other authorized sources when possible.\n\n3. **Validate and print.** Map legacy `completed` to Succeeded, `failed` and `nsfw` to Failed/blocked, and `pending`, `submitting`, `queued`, and `in_progress` to Unfinished. Map Canvas `completed` to Succeeded, `failed` to Failed/blocked, and `queued` and `running` to Unfinished. For other verified sources, use their documented status semantics. Bucket missing or unrecognized statuses as Unknown. Reconcile each numeric Jobs count against the sum of its status buckets. If a read is incomplete, identify the affected source and label any reported counts as partial. Use a dash for missing results.\n\n   Print the environment and exact UTC endpoints with the inclusive start and exclusive end. State that the cohort is jobs created during the window and that statuses are as of the run. If `as_of_date` is historical, clarify that it sets the creation window and statuses still reflect what was observed at execution. Show a compact table by source with Jobs, Succeeded, Failed/blocked, and Unfinished. Add Unknown only when a reported row has unknown statuses. Omit rates. When verified labels are available, show up to three most-used tool or model labels ranked by unique generation job count, with source attribution when needed to avoid pooling potentially overlapping sources. End with a one-line data coverage note naming material exclusions, confirmed mirrors, unresolved overlap, and unavailable or incomplete sources as applicable. When no store could be queried, print the window, the environment if known, and the source request or unavailable-source result without a counts table."
      }
    },
    {
      "id": "output",
      "label": "Conversation Summary",
      "type": "output",
      "config": {}
    }
  ],
  "edges": [
    {
      "source": "input",
      "sourcePort": "result",
      "target": "summary",
      "targetPort": "input"
    },
    {
      "source": "summary",
      "sourcePort": "result",
      "target": "output",
      "targetPort": "input"
    }
  ]
}
```
