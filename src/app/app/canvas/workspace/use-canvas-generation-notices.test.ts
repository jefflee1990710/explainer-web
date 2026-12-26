import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from "jsdom";
import type { CanvasNode, CanvasNodeData } from "@/model/canvas";
import { I18nProvider } from "@/presentation/components/i18n-provider";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { useCanvasGenerationNotices } from "./use-canvas-generation-notices";

import { CANVAS_NOTIFICATION_KEY } from "./canvas-notification-preference";

const image = "https://assets.example.com/new.png";
const node = (id: string, data: CanvasNodeData, type: CanvasNode["type"] = "model"): CanvasNode =>
  ({ id, type, data, position: { x: 0, y: 0 } });

async function workspace(t: TestContext, locale: "en" | "zh-Hant") {
  const dom = new JSDOM('<div id="root"></div>', { url: `https://example.com/app/canvas/c?hl=${locale}` });
  const notices: { title: string; options: NotificationOptions & { image?: string } }[] = [];
  class Notice {
    static permission = "granted";
    constructor(title: string, options: NotificationOptions) { notices.push({ title, options }); }
  }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, React, Notification: Notice, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Reflect.deleteProperty(globalThis, "Notification");
  });
  function Observer({ nodes }: { nodes: CanvasNode[] }) {
    useCanvasGenerationNotices("c", "Demo", nodes, STATIC_CANVAS_MODELS);
    return null;
  }
  const render = (...nodes: CanvasNode[]) => act(async () => {
    // eslint-disable-next-line react/no-children-prop -- I18nProvider requires children alongside the server locale.
    root.render(React.createElement(I18nProvider, { initialLocale: locale, children: React.createElement(Observer, { nodes }) }));
  });
  return { notices, render, storage: dom.window.localStorage };
}

test("notifies once per completed job, including running jobs on load and fast flow reruns", async t => {
  const { notices, render } = await workspace(t, "zh-Hant");
  const old = node("video", { status: "completed", lastJobId: "old", outputKind: "video" });
  await render(old, node("still", { status: "running", lastJobId: "a" }));
  assert.equal(notices.length, 0);
  const still = node("still", {
    status: "completed", lastJobId: "a", label: "片頭", modelId: "google:gemini-nano-banana-3",
    outputUrl: image, resolution: "2k", aspectRatio: "16:9", lastCostUsd: 0.0907, prompt: "private",
  });
  const video = node("video", {
    status: "completed", lastJobId: "b", label: "預告", outputKind: "video", outputUrl: "movie.mp4",
    outputMeta: { url: "movie.mp4", durationSec: 6, width: 1920, height: 1080 },
  });
  await render(still, video);
  await render(node("still", { ...still.data, label: "新名稱" }), video);
  assert.equal(notices.length, 2);
  assert.equal(notices[0].title, "片頭 · 生圖 完成");
  assert.deepEqual(notices[0].options, {
    body: "Nano Banana 3 · 2K · 16:9 · Demo", tag: "gen:canvas:c:a", icon: "/logo-mark.png", image,
    data: { href: "/app/canvas/c?hl=zh-Hant" },
  });
  assert.match(notices[1].title, /預告 · 影片/);
  assert.equal(notices[1].options.body, "1920×1080 · 6s · Demo");
  assert.equal(notices[1].options.image, undefined);
  await render(node("still", { ...still.data, lastJobId: "rerun" }));
  assert.equal(notices[2].options.tag, "gen:canvas:c:rerun");
});

test("muted completions are consumed without replay when notifications are enabled again", async t => {
  const { notices, render, storage } = await workspace(t, "en");
  await render(node("muted", { status: "running", lastJobId: "muted-job" }));
  storage.setItem(CANVAS_NOTIFICATION_KEY, "false");
  const done = node("muted", { status: "completed", lastJobId: "muted-job", outputKind: "text" });
  await render(done);
  assert.equal(notices.length, 0);
  storage.setItem(CANVAS_NOTIFICATION_KEY, "true");
  await render(done);
  assert.equal(notices.length, 0);
  await render(node("muted", { ...done.data, lastJobId: "next-job" }));
  assert.equal(notices.length, 1);
});

test("ignores waiting, restored, failed and stale results; text and outfit completions notify", async t => {
  const { notices, render } = await workspace(t, "en");
  const old = node("x", { status: "completed", lastJobId: "old", outputUrl: image, outputKind: "image" });
  await render(old);
  await render(node("x", { ...old.data, status: "queued", lastJobId: undefined }));
  await render(old);
  await render(node("x", { ...old.data, lastJobId: "fail", status: "failed" }));
  await render(node("x", { ...old.data, lastJobId: "stale", staleOutputUrl: image }));
  const outfit = { label: "Ada", toolParams: { versionId: "outfit" } };
  await render(node("y", { status: "idle" }), node("z", { ...outfit, status: "running" }, "character"));
  assert.equal(notices.length, 0);
  await render(
    node("y", { status: "completed", lastJobId: "writer", modelId: "argolink:writer", outputKind: "text", text: "private" }),
    node("z", { ...outfit, status: "completed", outputKind: "image", outputUrl: image }, "character"),
  );
  assert.equal(notices.length, 2);
  assert.equal(notices[0].title, "writer · Text is ready");
  assert.equal(notices[0].options.body, "Demo");
  assert.equal(notices[0].options.icon, "/logo-mark.png");
  assert.equal(notices[1].options.body, "Character outfit · Demo");
  assert.equal(notices[1].options.image, image);
});
