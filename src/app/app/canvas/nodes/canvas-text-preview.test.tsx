// Local DOM regression tests; no provider calls.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { it } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from "jsdom";
import { CanvasTextDialogField } from "./canvas-text-dialog-field";
import { WiredPromptField } from "./wired-prompt-field";

it("node text previews pass wheel events through and only edit in a dialog", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, InputEvent: dom.window.InputEvent, React, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const saved: string[] = [];
  let wheelCount = 0;
  try {
    await act(async () => root.render(<div onWheel={() => wheelCount++}><CanvasTextDialogField value="Original" ariaLabel="Text" onValue={(value) => saved.push(value)} className="nodrag nowheel" /></div>));
    const preview = host.querySelector<HTMLButtonElement>('[aria-label="Text"]')!;
    assert.equal(host.querySelector("textarea, input"), null);
    assert.equal(preview.closest(".nowheel"), null);
    assert.equal(preview.style.overflow, "hidden");
    const wheel = new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 80 });
    await act(async () => { preview.dispatchEvent(wheel); });
    assert.equal(wheel.defaultPrevented, false);
    assert.equal(wheelCount, 1);
    await act(async () => preview.click());
    assert.ok(document.querySelector('[role="dialog"] textarea'));
    const done = () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Done")!;
    const textarea = document.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Updated");
      textarea.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.deepEqual(saved, []);
    await act(async () => done().click());
    assert.deepEqual(saved, ["Updated"]);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await act(async () => preview.click());
    await act(async () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!.click());
    assert.deepEqual(saved, ["Updated"]);

    await act(async () => root.render(<CanvasTextDialogField value="Locked" disabled onValue={() => assert.fail("disabled changed")} ariaLabel="Locked" />));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Locked"]')!.click());
    assert.equal(document.querySelector('[role="dialog"]'), null);

    let opened = 0;
    await act(async () => root.render(<WiredPromptField isZh={false} value="Wired prompt" wired onEdit={() => assert.fail("inline edit")} onOpenEditor={() => opened++} />));
    assert.equal(host.querySelector("textarea"), null);
    const prompt = host.querySelector<HTMLButtonElement>('[aria-label="Prompt"]')!;
    assert.equal(prompt.closest(".nowheel"), null);
    await act(async () => prompt.click());
    assert.equal(opened, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
