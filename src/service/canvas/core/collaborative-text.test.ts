import assert from "node:assert/strict";
import { test } from "node:test";
import * as Y from "yjs";
import { replaceCollaborativeText } from "./collaborative-text";

test("concurrent prompt inserts converge without losing either author's text", () => {
  const seed = new Y.Doc(); seed.getText("prompt").insert(0, "Hello world");
  const a = new Y.Doc(), b = new Y.Doc();
  Y.applyUpdate(a, Y.encodeStateAsUpdate(seed)); Y.applyUpdate(b, Y.encodeStateAsUpdate(seed));
  replaceCollaborativeText(a.getText("prompt"), "Hello beautiful world");
  replaceCollaborativeText(b.getText("prompt"), "Hello world!");
  const au = Y.encodeStateAsUpdate(a), bu = Y.encodeStateAsUpdate(b);
  Y.applyUpdate(a, bu); Y.applyUpdate(b, au);
  assert.equal(a.getText("prompt").toString(), "Hello beautiful world!");
  assert.equal(b.getText("prompt").toString(), a.getText("prompt").toString());
  Y.applyUpdate(a, bu);
  assert.equal(a.getText("prompt").toString(), "Hello beautiful world!");
});

test("unicode prompt replacement keeps untouched text and relative selection anchors", () => {
  const doc = new Y.Doc(); const text = doc.getText("prompt"); text.insert(0, "你好🌍世界");
  const anchor = Y.createRelativePositionFromTypeIndex(text, 4);
  replaceCollaborativeText(text, "你好🌍美麗世界");
  assert.equal(text.toString(), "你好🌍美麗世界");
  assert.equal(Y.createAbsolutePositionFromRelativePosition(anchor, doc)?.index, 6);
});
