// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { test } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from "jsdom";
import { CanvasAgentComposer, type CanvasAgentDraft } from "./canvas-agent-composer";
import { canvasAgentCopy } from "./canvas-agent-copy";
import { CanvasAgentEmpty } from "./canvas-agent-empty";
import { setReferenceSelection } from "./canvas-reference-editor";
import type { CanvasNode } from "@/model/canvas";

const copy = canvasAgentCopy(false);
const nodes: CanvasNode[] = [
  { id: "i", type: "media", position: { x: 0, y: 0 }, data: { mediaKind: "image", label: "Photo" } },
  { id: "v", type: "model", position: { x: 0, y: 0 }, data: { outputKind: "video", label: "Clip" } },
];

test("starters target current IDs, draft replacement is guarded and @ selects before queueing", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  try {
    for (const [selectedIds, references, label] of [
      [[], "", copy.suggestions[0]],
      [["i"], "[node:i] ", copy.starters.image[0]],
      [["v"], "[node:v] ", copy.starters.video[0]],
      [["i", "v", "missing"], "[node:i] [node:v] ", copy.starters.multiple[0]],
    ] as const) {
      let picked = "";
      await act(async () =>
        root.render(
          <CanvasAgentEmpty
            copy={copy}
            nodes={selectedIds.length ? nodes : []}
            selectedIds={selectedIds}
            onPick={(text) => {
              picked = text;
            }}
          />,
        ),
      );
      host.querySelector("button")!.click();
      assert.equal(picked, references + label);
      assert.equal(host.querySelectorAll('button img').length, selectedIds.length ? 0 : 3);
      assert.ok(host.textContent?.includes(copy.freeChat));
      assert.equal(host.textContent?.includes(copy.start), !selectedIds.length);
    }
    const sent: unknown[] = [];
    let stopped = false;
    const accepted: number[] = [];
    const dirty: boolean[] = [];
    let cancelled = false;
    let reject = false;
    function Harness({ draft }: { draft: CanvasAgentDraft }) {
      const [editing, setEditing] = React.useState(false);
      return (
        <CanvasAgentComposer
          copy={copy}
          isZh={false}
          busy
          nodes={nodes}
          groups={[]}
          onStop={() => {
            stopped = true;
          }}
          draft={draft}
          editingFailed={editing}
          onCancelEdit={() => {
            cancelled = true;
            setEditing(false);
          }}
          onDraftAccepted={(seq) => {
            accepted.push(seq);
            if (seq > 0) setEditing(true);
          }}
          onDirtyChange={(value) => dirty.push(value)}
          onSend={(...args) => {
            if (reject) return false;
            sent.push(args);
            setEditing(false);
            return true;
          }}
        />
      );
    }
    const render = (draft: CanvasAgentDraft) => act(async () => root.render(<Harness draft={draft} />));
    const imageUrls = ["https://example.org/p.png"];
    const documents = [{ name: "test.pdf", url: "https://example.org/test.pdf" }];
    await render({ text: "original", seq: 0, imageUrls, documents });
    window.confirm = () => false;
    await render({ text: "replacement", seq: 1 });
    const field = host.querySelector<HTMLElement>('[role="textbox"]')!;
    assert.equal(field.textContent, "original");
    assert.deepEqual(accepted, [0]);
    assert.equal(dirty.at(-1), true);
    window.confirm = () => true;
    await render({ text: "failed", seq: 2 });
    assert.deepEqual(accepted, [0, 2]);
    assert.equal(field.textContent, "failed");
    const cancel = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent === copy.cancel,
    )!;
    await act(async () => cancel.click());
    assert.equal(cancelled, true);
    assert.equal(field.textContent, "original");
    assert.ok(host.querySelector("img"));
    await render({ text: "retry", seq: 3 });
    const send = host.querySelector<HTMLButtonElement>('[type="submit"]')!;
    reject = true;
    await act(async () => send.click());
    assert.equal(field.textContent, "retry");
    reject = false;
    await act(async () => send.click());
    assert.deepEqual(sent.pop(), ["retry", [], [], false]);
    assert.equal(field.textContent, "original");
    assert.equal(dirty.at(-1), true);
    host.querySelector<HTMLButtonElement>('[aria-label="Stop response"]')!.click();
    assert.equal(stopped, true);
    field.textContent = "original @cl";
    setReferenceSelection(field, field.textContent.length);
    await act(async () => {
      field.dispatchEvent(new dom.window.InputEvent("input", { bubbles: true }));
    });
    assert.equal(host.querySelectorAll('[role="option"]').length, 1);
    const enter = () =>
      act(async () => {
        field.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
        );
      });
    await enter();
    assert.equal(sent.length, 0);
    assert.equal(field.querySelector("[data-reference]")?.textContent, "Clip");
    await enter();
    assert.deepEqual(sent, [["original [node:v]", imageUrls, documents, false]]);
    assert.equal(field.textContent, "");
    assert.equal(dirty.at(-1), false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
