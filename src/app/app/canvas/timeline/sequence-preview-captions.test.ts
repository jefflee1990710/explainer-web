import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SequencePreviewCaptions } from "./sequence-preview-captions";

const srt = "1\n00:00:01,000 --> 00:00:02,000\n第一句\n第二行\n\n2\n00:00:03,000 --> 00:00:04,000\n下一句";
const render = (text: string, time: number, settings: Parameters<typeof SequencePreviewCaptions>[0]["settings"] = { look: "bold", position: "top" }) =>
  renderToStaticMarkup(createElement(SequencePreviewCaptions, { text, time, settings, totalSec: 5 }));

describe("sequence caption preview", () => {
  it("uses absolute cue windows after forward and backward seeks", () => {
    assert.match(render(srt, 3.5), /下一句/);
    assert.match(render(srt, 1.5), /第一句\n第二行/);
    assert.equal(render(srt, 2), "");
    assert.equal(render(srt, 0), "");
  });

  it("shares ASS look color and caption positioning", () => {
    assert.match(render(srt, 1), /top-\[8%\]/);
    assert.match(render(srt, 1), /rgba\(255,255,0,1\)/);
    assert.match(render(srt, 1, { look: "clean", position: "middle" }), /top-1\/2/);
  });

  it("supports plain text, empty input and disabled captions", () => {
    assert.match(render("全片字幕", 4.9), /全片字幕/);
    assert.equal(render(" ", 1), "");
    assert.equal(renderToStaticMarkup(createElement(SequencePreviewCaptions, { text: srt, time: 1, totalSec: 5, settings: undefined })), "");
  });
});
