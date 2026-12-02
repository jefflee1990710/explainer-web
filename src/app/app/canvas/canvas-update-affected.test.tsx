// Local confirmation tests only; never submits a provider job.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { it } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from "jsdom";
import type { CanvasNode } from "@/model/canvas";
import { CanvasUpdateAffected } from "./canvas-update-affected";

it("requires explicit paid confirmation, supports cancel, and disables while running", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  const nodes: CanvasNode[] = [{ id: "changed", type: "model", position: { x: 0, y: 0 }, data: { modelId: "test", label: "Changed image", status: "completed", outputUrl: "old.png", staleOutputUrl: "old.png" } }];
  const calls: string[][] = [];
  const render = (disabled = false, current = nodes) => root.render(<CanvasUpdateAffected isZh nodes={current} edges={[]} disabled={disabled} onRun={async (ids) => { calls.push(ids); }} />);
  const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes(text))!;
  try {
    await act(async () => render());
    await act(async () => button("更新受影響節點").click());
    assert.ok(document.querySelector('[role="dialog"]'));
    assert.match(document.body.textContent!, /不是免費操作/);
    assert.deepEqual(calls, []);
    await act(async () => button("取消").click());
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await act(async () => button("更新受影響節點").click());
    await act(async () => button("確認並執行").click());
    assert.deepEqual(calls, [["changed"]]);
    await act(async () => render(true));
    assert.equal(button("更新受影響節點").disabled, true);
    await act(async () => render(false, nodes.map((node) => ({ ...node, data: { ...node.data, staleOutputUrl: undefined } }))));
    assert.equal(button("更新受影響節點").disabled, true);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
