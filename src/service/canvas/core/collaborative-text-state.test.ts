import assert from "node:assert/strict";
import { test } from "node:test";
import * as Y from "yjs";
import { createTextState, mergeTextState } from "./collaborative-text-state";

test("persisted seed supports concurrent edits, reload and duplicate delivery", () => {
  const seed = createTextState("Hello");
  const a = new Y.Doc(), b = new Y.Doc();
  Y.applyUpdate(a, seed); Y.applyUpdate(b, seed);
  a.getText("text").insert(5, " world"); b.getText("text").insert(0, "Say ");
  const first = mergeTextState(seed, Y.encodeStateAsUpdate(a));
  const second = mergeTextState(first.state, Y.encodeStateAsUpdate(b));
  assert.equal(second.value, "Say Hello world");
  assert.equal(mergeTextState(second.state, Y.encodeStateAsUpdate(a)).value, second.value);
});

test("reject malformed, oversized and non-text documents", () => {
  const seed = createTextState("");
  assert.throws(() => mergeTextState(seed, new Uint8Array([255])));
  assert.throws(() => mergeTextState(seed, new Uint8Array(262145)));
  const foreign = new Y.Doc(); foreign.getMap("settings").set("admin", true);
  assert.throws(() => mergeTextState(seed, Y.encodeStateAsUpdate(foreign)));
});
