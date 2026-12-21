import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canvasDashboardHref, canvasPageHref } from "@/app/app/canvas/canvas-href";

const ID = "674a1b2c3d4e5f6789012345";

describe("canvasPageHref", () => {
  it("puts the canvas id in the URL", () => {
    assert.equal(canvasPageHref(ID), `/app/canvas/${ID}`);
  });

  it("replaces an old id and keeps other params", () => {
    assert.equal(
      canvasPageHref(ID, "id=old&hl=zh-Hant"),
      `/app/canvas/${ID}?hl=zh-Hant`,
    );
  });

  it("preserves repeated filters without re-opening a project from the dashboard", () => {
    const search = new URLSearchParams("id=old&hl=en&tag=a&tag=b&template=explainer");
    assert.equal(canvasDashboardHref(search), "/app/canvas?hl=en&tag=a&tag=b");
    assert.equal(canvasPageHref("a/b", search), "/app/canvas/a%2Fb?hl=en&tag=a&tag=b");
    assert.equal(search.get("id"), "old");
    assert.equal(canvasDashboardHref("?id=old&template=explainer"), "/app/canvas");
  });

  it("drops the one-shot template param", () => {
    assert.equal(canvasPageHref(ID, { template: "explainer", hl: "en" }), `/app/canvas/${ID}?hl=en`);
  });
});
