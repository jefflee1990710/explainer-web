import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Position, ReactFlowProvider, type EdgeProps, type Node } from "@xyflow/react";
import { I18nProvider } from "@/presentation/components/i18n-provider";
import {
  CANVAS_EDGE_TYPES,
  CanvasEdgeDeleteButton,
  CanvasSelectableEdge,
  connectionDeleteControl,
} from "@/app/app/canvas/canvas-edge-delete-button";

test("a connection shows a delete button only while it is selected", () => {
  assert.equal(connectionDeleteControl({ selected: false, deletable: true }), "hidden");
  assert.equal(connectionDeleteControl({ selected: true, deletable: true }), "ready");
  assert.equal(connectionDeleteControl({ selected: true, deletable: false }), "locked");
});

test("the delete button names the action and can be disabled", () => {
  const ready = renderToStaticMarkup(
    createElement(CanvasEdgeDeleteButton, { isZh: true, disabled: false, onDelete: () => {} }),
  );
  assert.match(ready, /aria-label="刪除連線"/);
  assert.match(ready, /data-canvas-edge-delete/);
  assert.doesNotMatch(ready, /disabled/);

  const locked = renderToStaticMarkup(
    createElement(CanvasEdgeDeleteButton, { isZh: false, disabled: true, onDelete: () => {} }),
  );
  assert.match(locked, /aria-label="Cannot delete this connection"/);
  assert.match(locked, /disabled/);
});

test("selecting a connection keeps the existing bezier stroke", () => {
  const style = { stroke: "#38bdf8", strokeWidth: 2 };
  const idle = renderEdge({ selected: false, style });
  const picked = renderEdge({ selected: true, style });
  assert.match(idle, /#38bdf8/);
  assert.match(idle, /stroke-width:2/);
  assert.equal(edgePathMarkup(idle), edgePathMarkup(picked));
  assert.equal(CANVAS_EDGE_TYPES.default, CanvasSelectableEdge);
});

test("default arrows keep their normal size when selection or highlighting thickens the wire", () => {
  for (const [selected, strokeWidth] of [[false, 2], [true, 2], [false, 4], [true, 4]] as const) {
    const html = renderEdge({ selected, style: { stroke: "#a855f7", strokeWidth } });
    const marker = html.match(/<marker [^>]*>/)?.[0];
    assert.ok(marker, html);
    assert.match(marker, /markerUnits="userSpaceOnUse"/);
    assert.match(marker, /markerWidth="14"/);
    assert.match(marker, /markerHeight="14"/);
    assert.match(marker, /orient="auto-start-reverse"/);
    assert.match(html, /fill="#a855f7"/);
    assert.match(edgePathMarkup(html), new RegExp(`stroke-width:${strokeWidth}`));
  }
});

test("connections retain their interaction hit area, labels and explicit markers", () => {
  const html = renderEdge({ label: "Image input", interactionWidth: 28, markerEnd: "url(#existing)" });
  assert.match(html, /Image input/);
  assert.match(html, /stroke-width="28"/);
  assert.match(html, /marker-end="url\(#existing\)"/);
  assert.doesNotMatch(html, /<marker /);
  assert.match(renderEdge({}), /<marker /);
});

test("connections keep their Bezier path even with cards or collapsed groups in the way", () => {
  const blocker: Node = { id: "c", position: { x: 80, y: 0 }, measured: { width: 60, height: 100 }, data: {} };
  const clear = edgePathMarkup(renderEdge({}));
  assert.match(clear, /d="M[^"]*C/);
  assert.equal(edgePathMarkup(renderEdge({}, [blocker])), clear);
  assert.equal(edgePathMarkup(renderEdge({}, [{ ...blocker, hidden: true }])), clear);
  assert.equal(edgePathMarkup(renderEdge({}, [{ ...blocker, type: "groupFrame", data: { group: { collapsed: false } } }])), clear);
  assert.equal(edgePathMarkup(renderEdge({}, [{ ...blocker, type: "groupFrame", data: { group: { collapsed: true } } }])), clear);
});

function renderEdge(patch: Partial<EdgeProps>, initialNodes: Node[] = []): string {
  const props: EdgeProps = {
    id: "e1",
    source: "a",
    target: "b",
    sourceX: 10,
    sourceY: 20,
    targetX: 210,
    targetY: 20,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    selected: false,
    deletable: true,
    ...patch,
  };
  return renderToStaticMarkup(shell(createElement(CanvasSelectableEdge, props), initialNodes));
}

function shell(child: ReactNode, initialNodes: Node[]) {
  // eslint-disable-next-line react/no-children-prop
  return createElement(ReactFlowProvider, { initialNodes, children:
    // Required children props are part of these providers' public types.
    // eslint-disable-next-line react/no-children-prop
    createElement(I18nProvider, { initialLocale: "zh-Hant", children: child }) });
}

function edgePathMarkup(html: string): string {
  const match = html.match(/<path[^>]*class="react-flow__edge-path"[^>]*>/);
  assert.ok(match, html);
  return match[0];
}
