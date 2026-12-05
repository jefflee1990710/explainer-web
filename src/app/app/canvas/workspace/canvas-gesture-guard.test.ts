import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from "jsdom";
import { guardCanvasHistorySwipe } from "./canvas-gesture-guard";

test("canvas cancels horizontal browser navigation without swallowing pan or pinch events", () => {
  const dom = new JSDOM('<div id="canvas"><div id="node"></div></div><div id="outside"></div>');
  const doc = dom.window.document;
  const canvas = doc.getElementById("canvas")!;
  let propagated = 0;
  canvas.addEventListener("wheel", () => { propagated++; });
  doc.documentElement.style.overscrollBehaviorX = "auto";
  const cleanup = guardCanvasHistorySwipe(canvas);
  assert.equal(doc.documentElement.style.overscrollBehaviorX, "none");
  const wheel = (id: string, options = {}) => {
    const event = new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 100, ...options });
    doc.getElementById(id)!.dispatchEvent(event);
    return event;
  };
  assert.equal(wheel("node").defaultPrevented, true);
  assert.equal(propagated, 1);
  assert.equal(wheel("node", { ctrlKey: true }).defaultPrevented, false);
  assert.equal(wheel("node", { deltaX: 0, deltaY: 100 }).defaultPrevented, false);
  assert.equal(wheel("outside").defaultPrevented, false);
  cleanup();
  assert.equal(doc.documentElement.style.overscrollBehaviorX, "auto");
  assert.equal(wheel("node").defaultPrevented, false);
  dom.window.close();
});

test("nested horizontal scroll remains available until its edge", () => {
  const dom = new JSDOM('<div id="canvas"><div id="scroll" style="overflow-x:auto"><span id="child"></span></div></div>');
  const doc = dom.window.document;
  const scroll = doc.getElementById("scroll")!;
  Object.defineProperties(scroll, { scrollWidth: { value: 500 }, clientWidth: { value: 100 } });
  scroll.scrollLeft = 50;
  const cleanup = guardCanvasHistorySwipe(doc.getElementById("canvas")!);
  const event = () => new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 50 });
  const inside = event(); doc.getElementById("child")!.dispatchEvent(inside);
  assert.equal(inside.defaultPrevented, false);
  scroll.scrollLeft = 400;
  const edge = event(); doc.getElementById("child")!.dispatchEvent(edge);
  assert.equal(edge.defaultPrevented, true);
  cleanup(); dom.window.close();
});
