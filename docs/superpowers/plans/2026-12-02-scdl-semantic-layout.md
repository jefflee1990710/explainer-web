# Semantic SCDL and Automatic Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task-by-task.

**Goal:** Remove geometry from SCDL and consistently arrange successful SCDL/AI edits left to right.

**Architecture:** Preserve internal canvas positions but exclude them from XML. Share deterministic graph layout between import and AI editing, then fit the accepted layout in the browser.

**Tech Stack:** TypeScript, React Flow, saxes, Node test runner, tsx.

**Spec:** `docs/superpowers/specs/2026-12-02-scdl-semantic-layout-design.md`

## Global Constraints

- No paid provider calls or generation; no Higgsfield API calls.
- Preserve semantic settings, media, runtime records, and connection order.
- Invalid/conflicting documents apply no partial changes.
- Legacy coordinates are accepted but ignored; new exports contain none.

## Review Focus

- Manual position changes must not create SCDL dirty/conflict state.
- Disconnected graphs, shared inputs and groups must avoid overlaps.
- Large or expanded node cards must not overlap adjacent columns.
- Diagnosis-only AI turns and rejected imports must not move the viewport.
- Coordinate-independent equality must not suppress a semantic save or bypass CAS conflicts.

### Task 1: Coordinate-free SCDL

**Files:** `src/service/canvas/core/scdl/codec.ts`, its tests, `public/schemas/scdl-v1.xsd`, `.cursor/skills/scdl-authoring/SKILL.md`, `src/service/canvas-agent/prompt.test.ts`.

**Interfaces:** Keep `encodeScdl(graph)` and `decodeScdl(xml)` signatures. Decode creates internal placeholder positions; layout owns final coordinates.

- [ ] Add failing tests for coordinate-free exports/imports, ignored legacy coordinates, position-independent encoding, preserved multiline strings and edge order.
- [ ] Run `npx tsx --test src/service/canvas/core/scdl/*.test.ts` and confirm new assertions fail.
- [ ] Update encoder/decoder and XSD to accept coordinate-free nodes and optional legacy coordinates; revise skill and its example.
- [ ] Run SCDL and prompt tests; ensure all pass, including the actual skill example.

### Task 2: Shared deterministic layout

**Files:** New `src/service/canvas/core/graph/auto-layout.ts` and `auto-layout.test.ts`; update `src/service/canvas-agent/tools.ts`.

**Interfaces:** `autoLayoutGraph(graph: CanvasAgentGraph, dimensions?: ReadonlyMap<string, {width: number; height: number}>): CanvasAgentGraph`. Keep graph content and edge ordering intact; output updated positions only.

- [ ] Add failing tests for chains, branching/shared inputs, disconnected components, varying dimensions, groups, deterministic reruns and safe cycle handling.
- [ ] Run the new test file to confirm failure.
- [ ] Implement dependency columns with non-overlapping bounds, group-aware spacing and deterministic ordering. Reuse from `arrange_layout`.
- [ ] Run layout and existing agent-tool tests; verify structural data and runtime state are unchanged.

### Task 3: Apply layout at successful edit boundaries

**Files:** `src/app/app/canvas/workspace/use-canvas-document.ts`, `src/service/canvas-agent/turn-use-case.ts` (or the final commit boundary it delegates to), associated tests; `src/app/app/canvas/canvas-workspace.tsx` only if viewport fitting needs wiring.

**Interfaces:** Existing `applyScdl(before, after)` remains atomic; layout is applied to the validated candidate before saving. AI layout runs once at final successful graph-change boundary, not solely via model tool invocation. Fit view follows accepted new positions after node measurement.

- [ ] Add regression tests for valid import layout, rejected/conflicting import no mutation, AI edit without arrange tool, diagnosis-only no movement, manual dragging no XML change and retained edge order.
- [ ] Confirm failures before implementation.
- [ ] Integrate shared layout and fit-view behavior, checking existing reconciliation and save concurrency guards before altering them.
- [ ] Run affected SCDL, layout, agent and graph-edit tests, then `npx tsc --noEmit`, targeted ESLint and `git diff --check`.
- [ ] Review the final diff against every acceptance criterion; report checks and any unverified browser behavior. Commit only when requested.
