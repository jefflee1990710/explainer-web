import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import {
  buildCanvasAgentContext,
  buildCanvasAgentSystemPrompt,
  buildCanvasAgentRepairPrompt,
  buildCanvasAgentSummaryPrompt,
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
    assert.ok(/one sentence[\s\S]*one main action[\s\S]*Look:[\s\S]*Rules:[\s\S]*Avoid:/i.test(text));
    assert.ok(!text.includes('JSON, labels, alternatives'));
    assert.match(text, /Every new image or video generation node in a video-creation workflow MUST receive its prompt from a visible text LLM model node/);
    assert.match(text, /camera position, height, angle/);
    const camera = text.split('## Camera planning')[1]?.split('\n## ')[0];
    assert.ok(camera, 'Camera planning is missing from the assistant prompt');
    for (const cue of ['Eye-level', 'High angle', 'Low angle', 'imagePrompt', 'videoPrompt']) {
      assert.ok(camera.includes(cue), cue);
    }
    assert.match(text, /color palette/);
    assert.match(text, /theme and emotional intent/);
    assert.match(text, /character identity/);
    assert.match(text, /props and physical properties/);
    assert.match(text, /scene geography/);
    assert.match(text, /Output only the final generation prompt/);
    assert.match(text, /These video-creation rules override/);
    assert.match(text, /Never bypass the text LLM/);
  });

  it("explains create_scene writer wiring, editing and standalone stills", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "en", graph: graph() });
    const guidance = text.split("\n").find(line => line.startsWith("- create_scene"))!;
    assert.match(guidance, /videoPrompt.*visible text LLM writer/);
    assert.match(guidance, /imageWriterNodeId.*videoWriterNodeId/);
    assert.match(guidance, /standalone stills.*inline/i);
    assert.doesNotMatch(guidance, /uses inline visual prompts/);
  });

  it("groups by independent run scope and protects existing frames", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "yue", graph: graph() });
    for (const rule of ["Run group", "batch_add_nodes", "shared inputs outside", "Final Edit", "single node", "01 ·", "update_group", "collapsed state"]) {
      assert.ok(text.split("# Grouping")[1]?.includes(rule), rule);
    }
  });

  it("keeps video prompt writers mandatory during repair", () => {
    const text = buildCanvasAgentRepairPrompt({ graph: graph(), gapLines: "Video prompt is missing" });
    // The full authoring guide stays in the shared system prompt the repair turn continues under.
    assert.match(text, /follow # Video prompt authoring/);
    assert.match(buildCanvasAgentSystemPrompt({ language: "en", graph: graph() }), /# Video prompt authoring/);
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
    assert.ok(/openrouter:heygen\/avatar-iv .*startImage\*:image,refAudio\*:audio,prompt:text/.test(text));
    assert.ok(/talking head.*startImage.*refAudio.*durationSeconds/i.test(text));
    assert.ok(/scro:tts.*spoken transcript only/.test(text));
    assert.match(text, /scro:explainer-video/);
    assert.ok(!/tool "talking-head"|scro:explainer(?!-video)|scro:talking-head(?!-clip)|set_director_finish|planning for free|free planning card/.test(text));
    assert.match(text, /scro:talking-head-clip/);
    assert.doesNotMatch(text, /tool "(?:swap|teleport)"/);
    assert.doesNotMatch(text, /Swap, Teleport, and Talking Head land as director cards/);
    assert.doesNotMatch(text, /^scro:life \|/m);
    assert.match(text, /ffmpeg:concat/);
    assert.match(text, /ffmpeg:smooth-silence/);
    assert.doesNotMatch(text, /prompt-abc/);
    assert.match(buildCanvasAgentContext(graph()), /prompt-abc/);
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
    assert.ok(text.includes("detach_director({nodeId})"));
  });

  it("keeps creation and repair native and avoids promising background planning in summaries", () => {
    const input = { language: "en" as const, graph: graph() };
    for (const text of [buildCanvasAgentSystemPrompt(input), buildCanvasAgentRepairPrompt({ graph: input.graph, gapLines: "Missing prompt" })]) {
      assert.ok(/never create, replan or execute.*Director/i.test(text));
      assert.ok(text.includes("validate_workflow"));
    }
    const summary = buildCanvasAgentSummaryPrompt({ graph: input.graph });
    assert.ok(!/planning for free|new nodes are wired and ready/i.test(summary));
  });

  it("connects scene checkpoints to timed editable titles, validation and visual review", () => {
    const text = buildCanvasAgentSystemPrompt({ language: "en", graph: graph() });
    for (const tool of ["save_creative_plan", "update_project_memory", "create_scene", "duplicate_scene", "estimate_workflow_cost", "get_execution_status", "inspect_output"]) {
      assert.ok(text.includes(tool), tool);
    }
    assert.ok(/update_sequence.*layers.*startSec.*endSec/.test(text));
    assert.ok(/validate_workflow.*finalNodeId.*title/.test(text));
    assert.ok(/inspect_output.*referenceNodeIds.*referenceAssetIds/.test(text));
  });
});
