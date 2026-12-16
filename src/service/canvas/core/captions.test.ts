import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { applyCaptionScript } from "@/service/canvas/execution/caption-traditional";
import {
  autoCaptionsCostUsd,
  cuesFromScribeWords,
  cuesFromSubtitleText,
  cuesToAss,
  cuesToSrt,
  parseSrt,
} from "@/service/canvas/core/captions";
import { resolveNodeInputs } from "@/service/canvas/core/graph";

describe("auto captions", () => {
  it("writes Cantonese captions in Hong Kong Traditional and leaves other languages unchanged", () => {
    const simplified = "这段是香港广东话测试。今天天气很好，我们现在试一下自动字幕，看下识不识得写回口语。";
    const traditional = applyCaptionScript(simplified, "yue");
    assert.equal(
      traditional,
      "這段是香港廣東話測試。今天天氣很好，我們現在試一下自動字幕，看下識不識得寫回口語。",
    );
    assert.equal(applyCaptionScript("這段係繁體。", "yue"), "這段係繁體。");
    assert.equal(applyCaptionScript(simplified, "zh"), simplified);
    assert.equal(applyCaptionScript("Hello 123", "en"), "Hello 123");
    assert.equal(applyCaptionScript(simplified, "auto"), simplified);
  });

  it("bills Scribe at $0.20 per hour", () => {
    assert.equal(autoCaptionsCostUsd(3600), 0.2);
    assert.equal(autoCaptionsCostUsd(18), 0.001);
    assert.equal(autoCaptionsCostUsd(0), 0);
  });

  it("groups word times into short cues and round-trips SRT", () => {
    const cues = cuesFromScribeWords([
      { text: "你好世界", start: 0.1, end: 0.8, type: "word" },
      { text: "。", start: 0.8, end: 0.9, type: "word" },
      { text: " ", start: 0.9, end: 0.9, type: "spacing" },
      { text: "字幕", start: 1, end: 1.4, type: "word" },
      { text: "測試", start: 1.4, end: 1.8, type: "word" },
      { text: "。", start: 1.8, end: 2, type: "word" },
      { text: "(laughter)", start: 2, end: 2.4, type: "audio_event" },
    ]);
    assert.equal(cues.length, 2);
    assert.equal(cues[0]?.text, "你好世界。");
    assert.equal(cues[1]?.text, "字幕測試。");
    const parsed = parseSrt(cuesToSrt(cues));
    assert.equal(parsed[1]?.text, "字幕測試。");
    assert.ok(parsed[1]!.start >= 0.8);
  });

  it("preserves Scribe pauses, estimates edited cues, and leaves static output unchanged", () => {
    const timed = cuesFromScribeWords([
      { text: "Hi", start: 0, end: 0.21 }, { text: " ", type: "spacing" },
      { text: "there!", start: 0.86, end: 1.5 },
    ]);
    const cues = parseSrt(cuesToSrt(timed));
    const options = { mode: "active-word", color: "#123456", timed };
    const active = cuesToAss(cues, 720, 1280, "Arial", options);
    assert.match(active, /0:00:00.00,0:00:00.21,.*\{\\1c&H563412&\}Hi/);
    assert.match(active, /0:00:00.21,0:00:00.86,.*,,Hi there!/);
    assert.match(active, /0:00:00.86,0:00:01.50,.*Hi \{\\1c&H563412&\}there!/);
    assert.equal(cuesToAss(cues, 720, 1280, "Arial"), cuesToAss(cues, 720, 1280, "Arial", { timed }));
    const edit = cuesToAss([{ ...cues[0], text: "你好" }], 720, 1280, "Arial", options);
    assert.match(edit, /0:00:00.75,0:00:01.50,.*你\{\\1c&H563412&\}好/);
    assert.doesNotMatch(edit, /there/);
    const karaoke = cuesToAss(cues, 720, 1280, "Arial", { ...options, mode: "karaoke" });
    assert.match(karaoke, /\\kf21\}Hi.*\\k65.*\\kf64\}there!/);
    assert.match(karaoke, /\\2c&HFFFFFF&/);
  });

  it("keeps portrait subtitles sized to the frame width with proportional side margins", () => {
    const ass = cuesToAss([], 1080, 1920, "Arial");
    const style = ass.split("\n").find((line) => line.startsWith("Style: Default,"))!.split(",");

    assert.equal(style[2], "60");
    assert.equal(style[19], "43");
    assert.equal(style[20], "43");
  });

  it("scales subtitle safe margins with a landscape frame", () => {
    const ass = cuesToAss([], 1920, 1080, "Arial");
    const style = ass.split("\n").find((line) => line.startsWith("Style: Default,"))!.split(",");

    assert.equal(style[2], "60");
    assert.equal(style[19], "77");
    assert.equal(style[20], "77");
  });

  it("treats plain text as one cue and reads a caption node's SRT into the burn node", () => {
    const plain = cuesFromSubtitleText("你好", 3);
    assert.equal(plain.length, 1);
    assert.equal(plain[0]?.end, 3);

    const captions: CanvasNode = {
      id: "cap",
      type: "model",
      position: { x: 0, y: 0 },
      data: {
        modelId: "scro:auto-captions",
        text: cuesToSrt([{ start: 0, end: 1.5, text: "你好" }]),
        outputUrl: "https://blob.example/a.srt",
        outputKind: "text",
        status: "completed",
      },
    };
    const video: CanvasNode = {
      id: "vid",
      type: "media",
      position: { x: 0, y: 0 },
      data: { mediaKind: "video", mediaUrl: "https://blob.example/v.mp4" },
    };
    const burn: CanvasNode = {
      id: "burn",
      type: "model",
      position: { x: 0, y: 0 },
      data: { modelId: "ffmpeg:burn-subtitles", prompt: "ignored" },
    };
    const edges: CanvasEdge[] = [
      { id: "e1", source: "cap", sourceHandle: "output", target: "burn", targetHandle: "prompt" },
      { id: "e2", source: "vid", sourceHandle: "output", target: "burn", targetHandle: "video" },
    ];
    const captionTimings = cuesFromScribeWords([{ text: "你好", start: 0, end: 1.5 }]);
    captions.data.outputMeta = { url: captions.data.outputUrl!, captionTimings };
    const resolved = resolveNodeInputs("burn", [captions, video, burn], edges);
    assert.deepEqual(resolved.inputs.captionTimings, captionTimings);
    const sequence = { ...burn, data: { modelId: "ffmpeg:sequence" } };
    const sequenceTimings = () => resolveNodeInputs("burn", [captions, video, sequence], edges).inputs.captionTimings;
    assert.deepEqual(sequenceTimings(), captionTimings);
    captions.data.outputUrl = "https://blob.example/new.srt";
    assert.equal(sequenceTimings(), undefined);
    assert.equal(resolveNodeInputs("burn", [captions, video, burn], edges).inputs.captionTimings, undefined);
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.match(resolved.inputs.prompt ?? "", /你好/);
      assert.equal(resolved.inputs.video, "https://blob.example/v.mp4");
    }
  });
});
