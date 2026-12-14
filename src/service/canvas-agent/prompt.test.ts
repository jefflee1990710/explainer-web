import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import {
  buildCanvasAgentSystemPrompt,
  buildCanvasAgentRepairPrompt,
  canvasAgentLanguageRule,
} from "@/service/canvas-agent/prompt";
import { createWorkingGraph } from "@/service/canvas-agent/working-graph";
import { CANVAS_AGENT_LANGUAGES } from "@/model/canvas-agent";

import { decodeScdl } from "@/service/canvas/core/scdl/codec";
import { validateScdlGraph } from "@/service/canvas/core/scdl/validate";

function graph() {
  return createWorkingGraph({
    nodes: [{ id: "prompt-abc", type: "prompt", position: { x: 0, y: 0 }, data: { text: "fox" } }],
    edges: [],
    catalog: STATIC_CANVAS_MODELS,
    assets: [],
  });
}

describe("canvas agent prompt", () => {
  it("loads the SCDL skill with a semantically valid XML example", () => {
    const prompt = buildCanvasAgentSystemPrompt({ language: "en", graph: graph() });
    assert.match(prompt, /# SCDL authoring/);
    const xml = /```xml\n([\s\S]*?)\n```/.exec(prompt)?.[1];
    assert.ok(xml);
    const candidate = decodeScdl(xml);
    validateScdlGraph(candidate, STATIC_CANVAS_MODELS);
    assert.equal(candidate.nodes[0].data.text, "Sunrise over Victoria Harbour");
  });

  it("loads the mandatory text LLM video prompt workflow with detailed visual guidelines", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "en", graph: graph() });
    assert.match(text, /# Video prompt authoring/);
    assert.match(text, /Every new image or video generation node in a video-creation workflow MUST receive its prompt from a visible text LLM model node/);
    assert.match(text, /camera position, height, angle/);
    assert.match(text, /color palette/);
    assert.match(text, /theme and emotional intent/);
    assert.match(text, /character identity/);
    assert.match(text, /props and physical properties/);
    assert.match(text, /scene geography/);
    assert.match(text, /Output only the final generation prompt/);
    assert.match(text, /These video-creation rules override/);
    assert.match(text, /Never bypass the text LLM/);
  });

  it("keeps video prompt writers mandatory during repair", () => {
    const text = buildCanvasAgentRepairPrompt({ language: "en", graph: graph(), gapLines: "Video prompt is missing" });
    assert.match(text, /# Video prompt authoring/);
    assert.match(text, /you may add only that required writer model/);
    assert.match(text, /Leave the media model's inline prompt empty/);
  });

  it("gives every language its own reply rule", () => {
    const rules = CANVAS_AGENT_LANGUAGES.map(canvasAgentLanguageRule);
    assert.equal(new Set(rules).size, rules.length);
    assert.match(canvasAgentLanguageRule("yue"), /Cantonese/);
    assert.match(canvasAgentLanguageRule("ja"), /Japanese/);
  });

  it("lists OpenRouter, Scro, and FFmpeg models and the current nodes", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "en", graph: graph() });
    assert.match(text, /minimax:MiniMax-H3/);
    assert.match(text, /scro:tts/);
    assert.match(text, /scro:character \| Character/);
    assert.match(text, /Seedream 5.0 Pro draws the blueprint/);
    assert.match(text, /scro:style-transfer/);
    assert.match(text, /imageModelId/);
    assert.match(text, /add_scro_group/);
    assert.match(text, /tool "talking-head"/);
    assert.match(text, /spoken transcript only/);
    assert.match(text, /A Talking Head Director is the exception/);
    assert.doesNotMatch(text, /tool "(?:swap|teleport)"/);
    assert.doesNotMatch(text, /Swap, Teleport, and Talking Head land as director cards/);
    assert.doesNotMatch(text, /^scro:life \|/m);
    assert.match(text, /ffmpeg:concat/);
    assert.match(text, /ffmpeg:smooth-silence/);
    assert.match(text, /prompt-abc/);
    assert.match(text, /chat-image-1/);
    assert.doesNotMatch(text, /mentalok:/);
  });

  it("states that the agent never runs generation", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "zh-Hant", graph: graph() });
    assert.match(text, /never run/i);
    assert.match(text, /2 to 4 short sentences/);
    assert.doesNotMatch(text, /GitHub README Markdown/);
    assert.doesNotMatch(text, /No Markdown symbols/);
    assert.match(text, /Run/);
    assert.match(text, /batch_delete_nodes/);
    assert.match(text, /batch_update_nodes/);
    assert.match(text, /batch_add_nodes/);
    assert.match(text, /call update_director_clips once/);
    assert.match(text, /do not delegate edits to a Director/);
    assert.doesNotMatch(text, /call replace_group once/);
    assert.match(text, /\[Context\]/);
    assert.match(text, /update_group with that group's memberIds/);
    assert.match(text, /replace_group does not re-plan Swap or Teleport/);
  });
});
