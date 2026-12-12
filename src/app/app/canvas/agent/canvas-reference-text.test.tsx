// Node imports are only used by the local test runner.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CanvasNode, CanvasGroup } from "@/model/canvas";
import { CanvasReferenceText } from "./canvas-reference-text";

Object.assign(globalThis, { React });
const nodes: CanvasNode[] = [{ id: "a", type: "model", position: { x: 0, y: 0 }, data: { label: "My image" } }];
const groups: CanvasGroup[] = [];

test("renders node and missing-group tokens as chips while preserving surrounding text", () => {
  const html = renderToStaticMarkup(<CanvasReferenceText text="Update [node:a] and [group:missing]." nodes={nodes} groups={groups} />);
  assert.match(html, /title="\[node:a\]"/);
  assert.match(html, />My image<\/span>/);
  assert.match(html, />missing<\/span>/);
  assert.match(html, /Update /);
  assert.match(html, / and /);
});

test("compacts legacy context blocks without hiding the user's request", () => {
  const text = "[Context]\nThe user pointed at these. Act on these ids.\n- node a · old-model · old prompt\n\nUpdate [node:a] styling.";
  const html = renderToStaticMarkup(<CanvasReferenceText text={text} nodes={nodes} compactContext />);
  assert.doesNotMatch(html, /The user pointed|old prompt|\[Context\]/);
  assert.match(html, /Update /);
  assert.match(html, / styling\./);
  assert.equal((html.match(/>My image<\/span>/g) ?? []).length, 1);
  assert.match(html, /bg-\[#12161f\]/);
  assert.match(html, /text-white/);
  assert.equal(renderToStaticMarkup(<CanvasReferenceText text="Plain text & <script>" />), "Plain text &amp; &lt;script&gt;");
});
