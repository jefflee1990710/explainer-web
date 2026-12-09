import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { CanvasAgentReadme, parseAgentReadme } from "@/app/app/canvas/agent/canvas-agent-readme";

describe("parseAgentReadme", () => {
  it("turns a README reply and older plain bullets into headings and lists", () => {
    const blocks = parseAgentReadme(
      "# What I built\n1. Jim still\n2. Hailuo clip\n\n## Why\n- Nano Banana keeps the face\n• cheaper than Pro\n",
    );
    assert.deepEqual(
      blocks.map((block) => block.kind),
      ["h", "ol", "h", "ul"],
    );
    assert.equal(blocks[1].kind === "ol" ? blocks[1].items[0] : "", "Jim still");
    assert.equal(blocks[3].kind === "ul" ? blocks[3].items.length : 0, 2);
  });

  it("turns a GFM table into columns and keeps the separator out of the rows", () => {
    const blocks = parseAgentReadme(
      "本集共有 **12 位**。\n\n| 角色 | PDF 照片數 | 狀態 |\n|---|---:|:---:|\n| NP Christy Chan | 5 | 已有角色卡 |\n\n現有角色仍需核對。\n",
    );
    assert.deepEqual(blocks.map((block) => block.kind), ["p", "table", "p"]);
    const table = blocks[1];
    assert.equal(table?.kind, "table");
    if (table?.kind !== "table") return;
    assert.deepEqual(table.headers, ["角色", "PDF 照片數", "狀態"]);
    assert.deepEqual(table.align, ["left", "right", "center"]);
    assert.deepEqual(table.rows, [["NP Christy Chan", "5", "已有角色卡"]]);
  });

  it("renders table cells without the markdown separator", () => {
    const html = renderToStaticMarkup(createElement(CanvasAgentReadme, {
      text: "| 角色 | 狀態 |\n|---|---|\n| NP Christy Chan | 已有角色卡 |\n",
    }));
    assert.match(html, /<table/);
    assert.match(html, /NP Christy Chan/);
    assert.doesNotMatch(html, /\|---\|/);
  });
});
