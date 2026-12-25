/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from "node:assert/strict";
import { test } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from "jsdom";
import { CanvasNotificationButton } from "./canvas-notification-button";
import { CANVAS_NOTIFICATION_KEY } from "./workspace/canvas-notification-preference";

test("requests permission only on click and persists the completion notification toggle", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://example.com" });
  let requests = 0;
  const notice = { permission: "default", requestPermission: async () => { requests++; notice.permission = "granted"; return "granted"; } };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, React, Notification: notice, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  try {
    await act(async () => root.render(<CanvasNotificationButton isZh />));
    const button = document.querySelector("button")!;
    assert.equal(requests, 0);
    await act(async () => button.click());
    assert.equal(requests, 1);
    assert.equal(button.getAttribute("aria-pressed"), "true");
    await act(async () => button.click());
    assert.equal(dom.window.localStorage.getItem(CANVAS_NOTIFICATION_KEY), "false");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    notice.permission = "denied";
    await act(async () => window.dispatchEvent(new dom.window.Event("focus")));
    assert.equal(button.disabled, true);
    assert.match(button.title, /網站設定/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    Reflect.deleteProperty(globalThis, "Notification");
  }
});
