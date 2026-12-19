import assert from "node:assert/strict";
import { test } from "node:test";
import { showBrowserGenerationNotice } from "./browser-generation-notice";

const input = {
  title: "Scene · Image is ready", body: "Storyboard", tag: "image",
  href: "/app/canvas?id=board", image: "https://assets.example.com/scene.png",
};

test("permission gates the service worker preview and simultaneous updates share one tag", async t => {
  const shown: NotificationOptions[] = [];
  const registration = { showNotification: (_title: string, options: NotificationOptions) => shown.push(options) };
  Object.assign(globalThis, { window: {}, Notification: { permission: "denied" } });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => registration } });
  t.after(() => { Reflect.deleteProperty(navigator, "serviceWorker"); });
  await showBrowserGenerationNotice(input);
  assert.equal(shown.length, 0);
  Object.assign(Notification, { permission: "granted" });
  await Promise.all([showBrowserGenerationNotice(input), showBrowserGenerationNotice(input)]);
  assert.deepEqual(shown, [{
    tag: input.tag, body: input.body, data: { href: input.href }, image: input.image, icon: input.image,
  }]);
});

test("page fallback focuses the open canvas without reloading and tolerates unavailable notifications", async () => {
  let focused = false;
  let clicked: () => void = () => assert.fail("missing notification");
  class Notice {
    static permission = "granted";
    constructor(_title: string, readonly options: NotificationOptions) { clicked = () => this.onclick?.(); }
    onclick?: () => void;
    close() {}
  }
  const location = { pathname: "/app/canvas", search: "?id=board", assign: () => assert.fail("reloaded canvas") };
  Object.assign(globalThis, { window: { location, focus: () => { focused = true; } }, Notification: Notice });
  await showBrowserGenerationNotice({ ...input, tag: "fallback" });
  clicked();
  assert.ok(focused);
  Object.assign(globalThis, { Notification: { permission: "granted" } });
  await assert.doesNotReject(showBrowserGenerationNotice({ ...input, tag: "unsupported" }));
});
