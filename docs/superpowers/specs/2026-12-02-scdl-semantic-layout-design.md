# SCDL semantic documents and automatic layout

## Approved design

SCDL describes editable workflow semantics, not canvas geometry. Nodes retain IDs, types, models, prompts, assets and settings; connections retain ports and order; groups retain membership and semantic settings. Exports omit node coordinates and viewport state. Legacy XML coordinates are accepted but ignored. Manual dragging does not change the SCDL document.

After a valid SCDL replacement or a completed AI graph edit, arrange the graph left to right by dependencies, respect node dimensions and group boundaries, prevent node overlap and minimize edge crossings. Fit the resulting graph in the viewport. Do not rearrange during intermediate edits or manual dragging. Layout cannot change edge order, runtime state, execution inputs or trigger generation/billing.

Validation remains all-or-nothing. Invalid XML and concurrent-baseline conflicts must not partially alter the canvas. Geometry-independent SCDL must not hide concurrent semantic changes.

## Approach

Use one shared deterministic pure layout function for SCDL and AI updates, with UI measurement information where available and conservative dimensions otherwise. Keep geometry in the persisted canvas model, outside the SCDL representation. Do not make automatic layout depend on the LLM remembering to invoke a tool.

An alternative was retaining optional coordinates in new exports; rejected because the user explicitly wants semantic-only documents. Keeping only the existing AI arrange tool was rejected because SCDL and AI completion need consistent guaranteed behavior.

## Scope

Update codec, schema, regression tests, automatic-layout integration and the shared agent skill. Preserve node content and multiline strings exactly. Existing requests for syntax highlighting and editor placement are separate and not approved by this specification.

## Acceptance

Coordinate-free XML round-trips semantics. Legacy coordinates have no effect. Identical graph semantics produce stable arrangement; disconnected components, branches, shared inputs and groups do not overlap. AI diagnosis-only turns do not rearrange a graph. Invalid or stale SCDL does not change graph or viewport. Manual dragging leaves XML unchanged.
