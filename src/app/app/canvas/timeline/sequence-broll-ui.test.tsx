// These Node imports are only executed by the local mock test runner.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { it } from "node:test";
import React, { act, useState } from "react";
// jsdom is already installed through fabric, and this test never invokes a provider.
// @ts-expect-error jsdom is a transitive development dependency without declarations.
import { JSDOM } from "jsdom";
import type { CanvasNode, CanvasEdge } from "@/model/canvas";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { GOOGLE_STATIC_MODELS } from "@/service/canvas/catalog/google-models";
import { CanvasNodeActionsContext, type CanvasNodeActionsContextValue } from "../nodes/port-colors";
import { SequenceTimelineDrawer } from "./sequence-timeline-drawer";
import { generateSequenceBroll } from "./sequence-broll-workflow";
import { readSequence } from "@/service/canvas/core/sequence";

it("normal drawer entry generates two mocked images, selects both, and replaces one B-roll window", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, InputEvent: dom.window.InputEvent, React, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  // jsdom has no canvas backend for the unrelated track thumbnails.
  dom.window.HTMLCanvasElement.prototype.getContext = () => null;
  const sequence = canvasSequenceSchema.parse({ tracks: { video: [{ id: "clip", ref: "video", outSec: 12 }], audio: [] } });
  let graph: { nodes: CanvasNode[]; edges: CanvasEdge[] } = {
    nodes: [{ id: "seq", type: "model", position: { x: 0, y: 0 }, data: { modelId: "ffmpeg:sequence", toolParams: { sequence } } }],
    edges: [{ id: "video", source: "main", sourceHandle: "output", target: "seq", targetHandle: "videos" }],
  };
  let counter = 0;
  const runs: string[] = [];
  function WorkspaceMock() {
    const [value, update] = useState(graph);
    const commit = (next: typeof graph) => { graph = next; update(next); };
    const actions = {
      nodes: value.nodes, edges: value.edges, catalog: GOOGLE_STATIC_MODELS, locale: "en", isFlowRunning: false,
      characterOptions: [], projectTitle: "Mock", outdatedNodes: new Map(),
      onDeleteNode: () => {}, onCopyNode: () => {}, onRunNode: (id) => { runs.push(id); }, onSwapModel: () => {}, onReorderTargetEdges: () => {}, onOpenLightbox: () => {}, onPlanExplainer: () => {}, onBuildScroDirector: () => {},
      onUpdateNodeData: (id, patch) => commit({ ...graph, nodes: graph.nodes.map((node) => node.id === id ? { ...node, data: { ...node.data, ...patch } } : node) }),
      onGenerateBrollCandidates: (nodeId, request) => generateSequenceBroll({ nodeId, request, models: GOOGLE_STATIC_MODELS, readGraph: () => graph, commit,
        newId: () => String(++counter), runNode: async (id) => {
          runs.push(id);
          commit({ ...graph, nodes: graph.nodes.map((node) => node.id === id ? { ...node, data: { ...node.data, outputUrl: `https://example.test/${id}.png`, outputKind: "image", status: "completed" } } : node) });
        },
      }),
    } as CanvasNodeActionsContextValue;
    return <CanvasNodeActionsContext.Provider value={actions}><SequenceTimelineDrawer canvasId="mock" planEdit={async () => ({ plan: { summary: 'Zoom', effects: [{ kind: 'motion', startSec: 1, endSec: 3 }] } })} nodeId="seq" onClose={() => {}} /></CanvasNodeActionsContext.Provider>;
  }
  const host = document.getElementById("root")!;
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(host);
  const button = (label: string) => [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === label)!;
  try {
    await act(async () => root.render(<WorkspaceMock />));
    const guide = host.querySelector<HTMLSelectElement>('select[aria-label="Safe area"]')!;
    await act(async () => { guide.value = 'TikTok'; guide.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    assert.ok(host.querySelector('[data-safe-area="TikTok"]'));
    dom.window.confirm = () => false;
    await act(async () => button('Render').click());
    assert.deepEqual(runs, []);
    dom.window.confirm = () => true;
    await act(async () => button('Render').click());
    assert.deepEqual(runs.splice(0), ['seq']);
    await act(async () => button('AI Editor').click());
    const saved = () => readSequence(graph.nodes[0].data.toolParams);
    await act(async () => button('Auto Editor · full timeline').click());
    await act(async () => button('Preview changes').click());
    assert.equal(saved().effects, undefined);
    assert.ok(button('Render').disabled);
    await act(async () => button('Apply').click());
    assert.equal(saved().effects?.[0].kind, 'motion');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!.click());
    assert.equal(saved().effects, undefined);
    await act(async () => button('Auto Editor · full timeline').click());
    await act(async () => button('Add text').click());
    assert.match(host.querySelector('[role="alert"]')!.textContent!, /replan/);
    assert.equal(button('Apply'), undefined);
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!.click());
    await act(async () => button("B-roll").click());
    // The shared text field opens its editor in a portal.
    await act(async () => host.querySelector<HTMLElement>('[aria-haspopup="dialog"]')!.click());
    const prompt = document.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(prompt, "City streets");
      prompt.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      prompt.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Done')!.click());
    await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    const generate = button("Confirm and create two candidates");
    assert.equal(generate.disabled, false);
    await act(async () => generate.click());
    assert.equal(runs.length, 2);
    const selects = [...host.querySelectorAll("select")];
    const candidates = selects.filter((select) => [...select.options].some((option) => option.text === "Choose existing media"));
    assert.equal(candidates.length, 2);
    assert.ok(candidates.every((select) => select.value));
    assert.notEqual(candidates[0]!.value, candidates[1]!.value);
    assert.equal(host.querySelectorAll("img").length, 2);
    assert.equal(readSequence(graph.nodes[0]!.data.toolParams).tracks.overlay.length, 0);
    await act(async () => button("Apply candidate 1").click());
    await act(async () => button("Apply candidate 2").click());
    const next = readSequence(graph.nodes[0]!.data.toolParams);
    assert.equal(next.tracks.overlay.length, 1);
    assert.equal(next.tracks.overlay[0]!.ref, candidates[1]!.value);
    assert.equal(next.tracks.video.length, 1);
    assert.equal(next.tracks.video[0]!.outSec, 12);
    assert.deepEqual(next.tracks.audio, []);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
