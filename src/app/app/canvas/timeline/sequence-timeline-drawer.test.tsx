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
import { readSequence } from "@/service/canvas/core/sequence";

it("keeps the core tabs, undo and render confirmation, and restores removed media", async () => {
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
  const runs: string[] = [];
  function WorkspaceMock() {
    const [value, update] = useState(graph);
    const commit = (next: typeof graph) => { graph = next; update(next); };
    const actions = {
      nodes: value.nodes, edges: value.edges, catalog: GOOGLE_STATIC_MODELS, locale: "en", isFlowRunning: false,
      characterOptions: [], projectTitle: "Mock", outdatedNodes: new Map(),
      onDeleteNode: () => {}, onCopyNode: () => {}, onRunNode: (id) => { runs.push(id); }, onSwapModel: () => {}, onReorderTargetEdges: () => {}, onOpenLightbox: () => {}, onPlanExplainer: () => {}, onBuildScroDirector: () => {},
      onUpdateNodeData: (id, patch) => commit({ ...graph, nodes: graph.nodes.map((node) => node.id === id ? { ...node, data: { ...node.data, ...patch } } : node) }),
    } as CanvasNodeActionsContextValue;
    return <CanvasNodeActionsContext.Provider value={actions}><SequenceTimelineDrawer nodeId="seq" onClose={() => {}} /></CanvasNodeActionsContext.Provider>;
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
    const saved = () => readSequence(graph.nodes[0].data.toolParams);
    const icon = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    for (const gone of ['Sources', 'B-roll', 'AI Editor']) assert.equal(button(gone), undefined);
    for (const tab of ['Video Layout', 'Transcript', 'Effects', 'Inspector']) await act(async () => button(tab).click());
    await act(async () => button('Add text').click());
    assert.equal(saved().tracks.overlay.length, 1);
    await act(async () => icon('Undo').click());
    assert.equal(saved().tracks.overlay.length, 0);
    // Effects can be selected, dragged and deleted on the timeline.
    await act(async () => button('Effects').click());
    await act(async () => button('+ Blur').click());
    await act(async () => button('Inspector').click());
    const effect = () => host.querySelector<HTMLButtonElement>('button[title="Blur"]')!;
    const pointer = (target: EventTarget, type: string, clientX: number) => act(async () => {
      target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
    });
    await pointer(effect(), 'pointerdown', 100);
    assert.equal(effect().getAttribute('aria-pressed'), 'true');
    assert.ok(button('Remove'));
    assert.equal(document.activeElement, host.querySelector('[data-testid="sequence-timeline"]'));
    await pointer(dom.window, 'pointermove', 100 + parseFloat(effect().style.width) * 2);
    await pointer(dom.window, 'pointerup', 100);
    assert.deepEqual([saved().effects![0].startSec, saved().effects![0].endSec], [2, 3]);
    await act(async () => { document.activeElement!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
    assert.equal(saved().effects!.length, 0);
    await act(async () => icon('Undo').click());
    await act(async () => effect().click());
    await act(async () => icon('Ripple delete').click());
    assert.equal(saved().effects!.length, 0);
    await act(async () => button('Inspector').click());
    // A clip deleted earlier stays wired and can be put back from the inspector.
    assert.doesNotMatch(host.textContent!, /Unused media/);
    await act(async () => root.unmount());
    graph = { ...graph, nodes: graph.nodes.map((node) => ({ ...node, data: { ...node.data, toolParams: { sequence: { ...saved(), tracks: { ...saved().tracks, video: [] } } } } })) };
    const again = createRoot(host);
    await act(async () => again.render(<WorkspaceMock />));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Add source"]')!.click());
    assert.equal(saved().tracks.video[0]?.ref, 'video');
    assert.doesNotMatch(host.textContent!, /Unused media/);
    // The transcript picker stores the caption font and look.
    await act(async () => again.unmount());
    graph = { ...graph, nodes: graph.nodes.map((node) => ({ ...node, data: { ...node.data, toolParams: { sequence: { ...saved(), captionOverride: '1\n00:00:02,000 --> 00:00:04,000\nHello' } } } })) };
    const third = createRoot(host);
    await act(async () => third.render(<WorkspaceMock />));
    await act(async () => button('Transcript').click());
    await act(async () => icon('Candy').click());
    await act(async () => button('Pixel').click());
    assert.equal(saved().tracks.captions?.look, 'candy');
    assert.equal(saved().tracks.captions?.font, 'pixel');
    assert.match(host.querySelector('[data-canvas-playback-group]')!.innerHTML, /Scro Pixel/);
    await act(async () => button('Match style').click());
    assert.equal(saved().tracks.captions?.font, undefined);
    await act(async () => third.unmount());
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
