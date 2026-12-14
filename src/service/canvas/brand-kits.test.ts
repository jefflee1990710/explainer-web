import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { brandScope, prepareBrand } from "./brand-kits";
import { brandExport, brandSnapshot } from "@/model/canvas-brand";
import { canvasSettingsDataSchema } from "@/model/canvas-settings";

const kit = {
  font: "Arial" as const,
  color: "#abcdef",
  ink: "#123456",
  voice: "Direct",
  audience: "Founders",
  visualStyle: "Print",
  cta: "Try it",
  prompt: "Write a headline",
};

test("private scope follows the signed-in user and team scope follows current membership", () => {
  const project = { clerkUserId: "a", editorUserIds: ["b"] };
  assert.equal(brandScope("a", null), "personal:a");
  assert.equal(brandScope("a", "id", project), brandScope("b", "id", project));
  assert.throws(() => brandScope("c", "id", project));
  assert.throws(() => brandScope("b", "id", null));
  assert.throws(() => brandScope("", null));
});

test("logo excluded before transmission and on server unless explicitly opted in", async () => {
  const logo =
    "data:image/png;base64," +
    (
      await sharp({
        create: { width: 2, height: 2, channels: 3, background: "red" },
      })
        .png()
        .toBuffer()
    ).toString("base64");
  assert.deepEqual(brandSnapshot({ ...kit, logo }, false), kit);
  assert.deepEqual(await prepareBrand({ ...kit, logo }, false), kit);
  assert.match(
    (await prepareBrand({ ...kit, logo }, true)).logo!,
    /^data:image\/png;base64,/,
  );
  for (const bad of [
    "https://example.org/a.png",
    "data:image/svg+xml;base64,YQ==",
    "data:image/png;base64,YQ==",
  ]) {
    await assert.rejects(prepareBrand({ ...kit, logo: bad }, true));
  }
});

test("exports reusable prompt and valid settings without logo or execution nodes", () => {
  const nodes = brandExport({ ...kit, logo: "private" }, { x: 10, y: 10 });
  assert.deepEqual(
    nodes.map((n) => n.type),
    ["prompt", "settings"],
  );
  assert.ok(!JSON.stringify(nodes).includes("private"));
  assert.match(nodes[0].data.text, /Write a headline/);
  assert.equal(
    canvasSettingsDataSchema.parse(nodes[1].data.settings).vars.brand_voice,
    "Direct",
  );
});
