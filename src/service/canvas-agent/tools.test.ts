import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CanvasNode } from "@/model/canvas";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import type { CanvasLibraryAsset } from "@/model/canvas-dto";
import { CANVAS_AGENT_TOOL_HANDLERS as T, buildCanvasAgentTools } from "@/service/canvas-agent/tools";
import { CANVAS_AGENT_MAX_ADDED_NODES, createWorkingGraph } from "@/service/canvas-agent/working-graph";
import { EDIT_TOOL_HANDLERS } from "@/service/canvas-agent/edit-tools";
import { SEQUENCE_TOOL_HANDLERS } from "@/service/canvas-agent/sequence-tools";
import { SMART_EDIT_TOOL_HANDLERS } from "@/service/canvas-agent/smart-edit-tools";

const SEEDREAM = "openrouter:bytedance-seed/seedream-5-0-pro";
const HAILUO = "minimax:MiniMax-H3";

const asset: CanvasLibraryAsset = {
  id: "char-1",
  source: "character",
  name: "Mia",
  mediaKind: "image",
  url: "https://blob.example/mia.png",
  createdAt: "2026-11-20T00:00:00.000Z",
};

function fresh(nodes: CanvasNode[] = []) {
  let n = 0;
  return createWorkingGraph({
    nodes,
    edges: [],
    catalog: STATIC_CANVAS_MODELS,
    assets: [asset],
    nextId: () => `id${++n}`,
  });
}

describe("canvas agent tools", () => {
  it('creates an inline Explainer Video brief without an orphan prompt or runnable output', async () => {
    const { computeExecutionWaves, getNodeOutputPortType } = await import('@/service/canvas/core/graph');
    const g = fresh();
    const modelId = 'scro:explainer-video';
    assert.ok(T.add_model_node(g, { modelId, durationSeconds: 23 }).error);
    const result = T.add_model_node(g, { modelId, promptText: 'How rain forms', durationSeconds: 45,
      aspectRatio: '1:1', toolParams: { style: 'diagram', language: 'yue' } });
    assert.equal(result.error, undefined);
    assert.equal(g.nodes.length, 1);
    assert.equal(g.nodes[0].data.prompt, 'How rain forms');
    assert.deepEqual(g.nodes[0].data.toolParams, { style: 'diagram', language: 'yue', duration: 45, aspectRatio: '1:1' });
    assert.equal(getNodeOutputPortType(g.nodes[0]), null);
    assert.deepEqual(computeExecutionWaves(g.nodes, g.edges), []);
  });
  it('reports the actual reference order and accepts a source-keyed background', () => {
    const g = fresh(['shop', 'cup'].map(id => ({ id, type: 'media', position: { x: 0, y: 0 }, data: { label: id, mediaKind: 'image', mediaUrl: asset.url } })));
    const result = T.add_model_node(g, {
      modelId: 'google:gemini-nano-banana-3', prompt: 'Cafe', aspectRatio: '4:3',
      wires: ['cup', 'shop'].map(sourceId => ({ sourceId, targetPort: 'refImages' })),
      toolParams: { imageReferenceRoles: { shop: 'background', cup: 'object' } },
    });
    assert.equal(result.error, undefined);
    const detail = T.get_node_detail(g, { nodeId: result.nodeId as string });
    assert.deepEqual(detail.referenceOrder, [
      { input: 'Input image 1', sourceId: 'cup', label: 'cup' },
      { input: 'Input image 2', sourceId: 'shop', label: 'shop' },
    ]);
    assert.deepEqual(detail.toolParams, { imageReferenceRoles: { shop: 'background', cup: 'object' } });
  });

  it('discovers Muse Video 2 and creates a priced reference-image node', () => {
    const g = fresh();
    const listed = T.list_models(g) as { models: string[] };
    const line = listed.models.find(line => line.startsWith('openrouter:meta/muse-video-2 |'));
    assert.ok(line);
    assert.match(line, /refImages:imagex20/);
    assert.match(line, /refAudio:audio/);
    assert.match(line, /\$0\.72\/5s/);
    assert.match(line, /resolutions: 720p/);
    const source = T.add_media_node(g, { assetId: asset.id });
    const result = T.add_model_node(g, {
      modelId: 'openrouter:meta/muse-video-2', prompt: 'Animate the character',
      durationSeconds: 30, aspectRatio: '21:9',
      wires: [{ sourceId: source.nodeId as string, targetPort: 'refImages' }],
    });
    assert.equal(result.error, undefined);
    const node = g.nodes.find(node => node.id === result.nodeId)!;
    assert.equal(node.data.modelId, 'openrouter:meta/muse-video-2');
    assert.equal(node.data.durationSeconds, 30);
    assert.equal(node.data.aspectRatio, '21:9');
    assert.ok(g.edges.some(edge => edge.target === node.id && edge.targetHandle === 'refImages'));
  });

  it('creates image nodes at the cheapest resolution and keeps 2k on equal prices', () => {
    const g = fresh();
    const listed = T.list_models(g) as { models: string[] };
    for (const [modelId, expected] of [['google:gemini-nano-banana-3', '1k'], ['openrouter:bytedance-seed/seedream-5-5', '1k'], ['google:gemini-3-pro-image', '2k']]) {
      const created = T.add_model_node(g, { modelId, prompt: 'A fox' });
      assert.equal(g.nodes.find(n => n.id === created.nodeId)!.data.resolution, expected);
      assert.ok(listed.models.find(line => line.startsWith(`${modelId} |`))!.includes(`quoted at ${expected}`));
    }
  });

  it('creates Seedance with supported defaults and reports end-frame dependency before Run', () => {
    const g = fresh([{ id: 'photo', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: asset.url } }]);
    const created = T.add_model_node(g, { modelId: 'openrouter:bytedance/seedance-2.0-mini', wires: [{ sourceId: 'photo', targetPort: 'endImage' }] });
    const n = g.nodes.find(n => n.id === created.nodeId)!;
    assert.equal(n.data.resolution, '720p');
    assert.match(String(created.error), /endImage requires startImage/);
  });

  it('rejects an Omni duration update beyond the two-frame limit without mutating the node', () => {
    const spec = STATIC_CANVAS_MODELS.find(s => s.provider === 'google' && s.category === 'video')!;
    const g = fresh([{ id: 'clip', type: 'model', position: { x: 0, y: 0 }, data: { modelId: spec.id, durationSeconds: 10 } }]);
    g.edges = ['startImage', 'endImage'].map(targetHandle => ({ id: targetHandle, source: 'photo', sourceHandle: 'output', target: 'clip', targetHandle }));
    assert.match(String(T.update_node(g, { nodeId: 'clip', durationSeconds: 15 }).error), /10s/);
    assert.equal(g.nodes[0].data.durationSeconds, 10);
  });
  it("hides Swap directors from sidebar discovery and assistant creation", () => {
    const g = fresh();
    const listed = T.list_models(g) as { models: string[] };
    const schema = buildCanvasAgentTools(g).add_scro_group.inputSchema as { safeParse: (input: unknown) => { success: boolean } };
    for (const [modelId, tool] of [["scro:swap", "swap"], ["scro:teleport", "teleport"]] as const) {
      const spec = STATIC_CANVAS_MODELS.find((item) => item.id === modelId)!;
      assert.equal(spec.hiddenInSidebar, true);
      assert.equal(spec.available, false);
      assert.ok(!listed.models.some((line) => line.startsWith(`${modelId} |`)));
      assert.equal(schema.safeParse({ tool }).success, false);
      assert.match(String(T.add_model_node(g, { modelId }).error), /not available/i);
      assert.match(String(T.add_scro_group(g, { tool }).error), /not available/i);
    }
    assert.equal(schema.safeParse({ tool: "life" }).success, true);
    assert.equal(STATIC_CANVAS_MODELS.find((item) => item.id === "scro:swap-render")?.hiddenInSidebar, true);
    assert.equal(STATIC_CANVAS_MODELS.find((item) => item.id === "scro:life")?.hiddenInSidebar, undefined);
    assert.equal(g.nodes.length, 0);
    assert.equal(g.ops.length, 0);
  });
  it("lists OpenRouter, Scro, and FFmpeg models (excluding legacy Mentalok)", () => {
    const res = T.list_models(fresh()) as { models: string[] };
    assert.ok(res.models.length >= 22);
    assert.ok(res.models.every((line) => !line.startsWith("mentalok:")));
    assert.ok(res.models.every((line) => !line.startsWith("scro:talking-head |")));
    assert.ok(res.models.every((line) => !line.startsWith("scro:life |")));
    assert.ok(res.models.some((line) => line.startsWith("scro:tts |")));
    assert.ok(res.models.some((line) => line.startsWith("scro:style-transfer |")));
    assert.ok(res.models.some((line) => line.startsWith("ffmpeg:concat |")));
    assert.ok(res.models.some((line) => line.startsWith("ffmpeg:audio-mux |")));
    assert.ok(res.models.every((line) => !line.startsWith("scro:explainer-frame |")));
  });

  it("does not create a prompt or recommend planning for hidden models", () => {
    const g = fresh();
    for (const modelId of ["scro:explainer", "scro:explainer-frame", "scro:director-frame"]) {
      const result = T.add_model_node(g, { modelId, promptText: "Explain inflation" });
      assert.ok(result.error);
      assert.doesNotMatch(String(result.error), /add scro:explainer/i);
    }
    assert.deepEqual(g.nodes, []);
  });

  it("keeps a saved Explainer character on the dropdown and rejects a character wire", () => {
    const exp = { nodeId: 'saved' };
    const g = fresh([{ id: exp.nodeId, type: 'model', position: { x: 0, y: 0 }, data: {
      modelId: 'scro:explainer', toolParams: { plannerMode: true, characterId: 'char-1' },
    } }]);
    T.add_media_node(g, { assetId: "char-1" });
    const card = g.nodes.find((n) => n.id === exp.nodeId)!;
    assert.equal(card.data.toolParams?.characterId, "char-1");
    assert.equal(g.edges.some((edge) => edge.target === exp.nodeId), false);
    assert.match(
      String(T.connect(g, { sourceId: g.nodes.find((n) => n.type === "character")!.id, targetId: exp.nodeId, targetPort: "character" }).error),
      /no character input/i,
    );
  });

  it("drops scro:character as an empty character", () => {
    const g = fresh();
    const created = T.add_model_node(g, {
      modelId: "scro:character",
      prompt: "warm smile",
    }) as { nodeId: string };
    const node = g.nodes.find((item) => item.id === created.nodeId)!;
    assert.equal(node.type, "model");
    assert.equal(node.data.modelId, "scro:character");
    assert.match(node.data.label!, /warm smile/);
    assert.equal(node.data.characterId, undefined);
    assert.equal(node.data.mediaUrl, undefined);
    assert.equal(node.data.outputUrl, undefined);
    assert.equal(node.data.prompt, "warm smile");
    assert.equal(node.data.status, "idle");
    assert.equal("error" in T.add_model_node(g, { modelId: "scro:character", toolParams: { characterId: "char-1" } }), true);
  });

  it("supports toolParams on Scro tools, audio -> refAudio wiring, and multi-video ffmpeg:concat", () => {
    const g = fresh();
    const tts = T.add_model_node(g, {
      modelId: "scro:tts",
      prompt: "Hello",
      toolParams: { language: "yue", voicePreset: "alan" },
    }) as { nodeId: string };
    const th = T.add_model_node(g, {
      modelId: "openrouter:heygen/avatar-iv",
      aspectRatio: "9:16",
    }) as { nodeId: string };
    assert.equal(
      (g.nodes.find((n) => n.id === tts.nodeId)?.data.toolParams as Record<string, unknown>)?.voicePreset,
      "alan",
    );

    const eAudio = T.connect(g, { sourceId: tts.nodeId, targetId: th.nodeId, targetPort: "refAudio" });
    assert.ok(!("error" in eAudio));

    const v1 = T.add_model_node(g, { modelId: HAILUO }) as { nodeId: string };
    const v2 = T.add_model_node(g, { modelId: HAILUO }) as { nodeId: string };
    const concat = T.add_model_node(g, {
      modelId: "ffmpeg:concat",
      toolParams: { ffmpegTransition: "pad-200ms" },
    }) as { nodeId: string };

    assert.ok(!("error" in T.connect(g, { sourceId: v1.nodeId, targetId: concat.nodeId, targetPort: "videos" })));
    assert.ok(!("error" in T.connect(g, { sourceId: v2.nodeId, targetId: concat.nodeId, targetPort: "videos" })));
    assert.equal(g.edges.filter((e) => e.target === concat.nodeId).length, 2);

    // Mismatched audio -> videos must return { error }
    const bad = T.connect(g, { sourceId: tts.nodeId, targetId: concat.nodeId, targetPort: "videos" });
    assert.ok("error" in bad);

    // Unknown toolParams key or non-existent characterId must return { error }
    const badParam = T.add_model_node(g, {
      modelId: "scro:tts",
      prompt: "Hi",
      toolParams: { unknownVoiceKey: "alan" },
    });
    assert.ok("error" in badParam);

    const badChar = T.add_model_node(g, {
      modelId: "scro:tts",
      prompt: "Hi",
      toolParams: { characterId: "missing-char-999" },
    });
    assert.ok("error" in badChar);
  });

  it("adds style transfer with an image model and an image wire", () => {
    const g = fresh([
      {
        id: "photo",
        type: "media",
        position: { x: 0, y: 0 },
        data: { mediaKind: "image", mediaUrl: "https://blob.example/photo.png" },
      },
      {
        id: "hero",
        type: "character",
        position: { x: 0, y: 80 },
        data: { characterId: "char-1", mediaKind: "image", mediaUrl: "https://blob.example/mia.png" },
      },
    ]);
    const bad = T.add_model_node(g, {
      modelId: "scro:style-transfer",
      toolParams: { imageModelId: "mentalok:flux-schnell" },
    }) as { error?: string };
    assert.match(bad.error ?? "", /imageModelId/);

    const node = T.add_model_node(g, {
      modelId: "scro:style-transfer",
      toolParams: { imageModelId: "google:gemini-nano-banana-2.1" },
      wires: [{ sourceId: "photo", targetPort: "image" }],
    }) as { nodeId?: string; error?: string };
    assert.equal(node.error, undefined);
    assert.equal(
      g.edges.some((edge) => edge.target === node.nodeId && edge.targetHandle === "image" && edge.source === "photo"),
      true,
    );
    const fromCharacter = T.connect(g, { sourceId: "hero", targetId: node.nodeId!, targetPort: "image" });
    assert.equal("error" in fromCharacter, false);
  });

  it("sends the available Scro group tools to add_scro_group", () => {
    const g = fresh();
    for (const modelId of ["scro:life", "scro:poster"]) {
      const res = T.add_model_node(g, { modelId, prompt: "x" }) as { error?: string };
      assert.match(res.error ?? "", /add_scro_group/);
    }
    assert.equal(g.ops.length, 0);
  });

  it("add_scro_group builds a wired Life group as add_node / add_edge ops", () => {
    const g = fresh();
    const res = T.add_scro_group(g, { tool: "life", characterId: "char-1", prompt: "cafe window" }) as {
      ok: boolean;
      nodeIds: string[];
      outputNodeId: string;
    };
    assert.equal(res.ok, true);
    assert.equal(res.nodeIds.length, 3);
    assert.equal(g.ops.filter((o) => o.kind === "add_node").length, 3);
    assert.equal(g.ops.filter((o) => o.kind === "add_edge").length, 2);
    assert.equal(g.nodes.find((n) => n.id === res.outputNodeId)?.data.modelId, SEEDREAM);
    assert.equal(g.addedNodes, 3);
  });

  it("keeps saved Swap director wiring editable", () => {
    const g = fresh([
      {
        id: "clip",
        type: "media",
        position: { x: 0, y: 0 },
        data: { mediaKind: "video", mediaUrl: "https://blob.example/clip.mp4" },
      },
    ]);
    const res = { nodeId: "saved-swap" };
    g.nodes.push(
      { id: res.nodeId, type: "model", position: { x: 400, y: 0 }, data: { modelId: "scro:swap", toolParams: { directorMode: true, sectionLength: 9 } } },
      { id: "saved-character", type: "character", position: { x: 0, y: 200 }, data: { characterId: "char-1" } },
    );
    g.groups.push({ id: "saved-group", kind: "swap", title: "Swap", color: "violet", memberIds: ["clip", res.nodeId, "saved-character"] });
    assert.ok(!T.connect(g, { sourceId: "clip", targetId: res.nodeId, targetPort: "video" }).error);
    assert.ok(!T.connect(g, { sourceId: "saved-character", targetId: res.nodeId, targetPort: "refImages" }).error);
    const card = g.nodes.find((n) => n.id === res.nodeId);
    assert.equal(card?.data.modelId, "scro:swap");
    assert.equal(card?.data.toolParams?.directorMode, true);
    assert.equal(card?.data.toolParams?.sectionLength, 9);
    assert.ok(g.edges.some((e) => e.source === "clip" && e.target === res.nodeId && e.targetHandle === "video"));
    assert.ok(g.edges.some((e) => e.target === res.nodeId && e.targetHandle === "refImages"));
    assert.equal(g.nodes.some((n) => n.data.modelId === "scro:swap-render"), false);
    const group = g.groups.find((item) => item.kind === "swap");
    const character = g.nodes.find((item) => item.type === "character");
    assert.ok(group);
    assert.ok(character);
    assert.ok(group.memberIds.includes(res.nodeId));
    assert.ok(group.memberIds.includes("clip"));
    assert.ok(group.memberIds.includes(character.id));

    const videoEdge = g.edges.find((item) => item.source === "clip" && item.target === res.nodeId);
    assert.ok(videoEdge);
    assert.ok(!("error" in T.disconnect(g, { edgeId: videoEdge.id })));
    const after = g.groups.find((item) => item.id === group.id);
    assert.ok(after);
    assert.equal(after.memberIds.includes("clip"), false);
    assert.ok(after.memberIds.includes(res.nodeId));
    assert.ok(after.memberIds.includes(character.id));
  });

  it("add_scro_group names the missing field", () => {
    const g = fresh();
    assert.match(String(T.add_scro_group(g, { tool: "life" }).error), /characterId/);
    assert.equal(g.ops.length, 0);
  });

  it("keeps a saved Talking Head character and rejects prompt changes and character wires", () => {
    const res = { nodeId: 'saved' };
    const g = fresh([{ id: res.nodeId, type: 'model', position: { x: 0, y: 0 }, data: {
      modelId: 'scro:talking-head', toolParams: { plannerMode: true, characterId: 'char-1' },
    } }]);
    assert.ok(T.update_node(g, { nodeId: res.nodeId, prompt: 'Hi everyone' }).error);
    T.add_media_node(g, { assetId: "char-1" });
    const card = g.nodes.find((n) => n.id === res.nodeId)!;
    assert.equal(card.data.toolParams?.characterId, "char-1");
    assert.equal(
      g.edges.some((edge) => edge.target === res.nodeId && edge.targetHandle === "character"),
      false,
    );
    assert.match(
      String(T.connect(g, { sourceId: "photo", targetId: res.nodeId, targetPort: "character" }).error),
      /no character input/i,
    );
  });

  it("add_scro_group never adds part of a group past the node limit", () => {
    const g = fresh();
    g.addedNodes = CANVAS_AGENT_MAX_ADDED_NODES - 2;
    const res = T.add_scro_group(g, { tool: "life", characterId: "char-1", prompt: "park" });
    assert.match(String(res.error), /limit/);
    assert.equal(g.ops.length, 0);
    assert.equal(g.nodes.length, 0);
  });

  it("builds prompt → image and logs ops in order", () => {
    const g = fresh();
    const p = T.add_prompt_node(g, { text: "a red fox" }) as { nodeId: string };
    const m = T.add_model_node(g, { modelId: SEEDREAM, aspectRatio: "9:16" }) as { nodeId: string };
    const c = T.connect(g, { sourceId: p.nodeId, targetId: m.nodeId, targetPort: "prompt" });
    assert.ok(!("error" in c));
    assert.deepEqual(g.ops.map((o) => o.kind), ["add_node", "add_node", "add_edge"]);
    const model = g.nodes.find((n) => n.id === m.nodeId);
    assert.equal(model?.data.aspectRatio, "9:16");
    assert.equal(model?.data.status, "idle");
    assert.equal(g.edges.length, 1);
  });

  it("returns an error for a port type mismatch instead of throwing", () => {
    const g = fresh();
    const v = T.add_model_node(g, { modelId: HAILUO }) as { nodeId: string };
    const i = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    const res = T.connect(g, { sourceId: v.nodeId, targetId: i.nodeId, targetPort: "refImages" });
    assert.ok("error" in res);
    assert.equal(g.edges.length, 0);
  });

  it("rejects non-OpenRouter models and unknown ids", () => {
    const g = fresh();
    assert.ok("error" in T.add_model_node(g, { modelId: "mentalok:flux-schnell" }));
    assert.ok("error" in T.add_model_node(g, { modelId: "nope" }));
    assert.equal(g.nodes.length, 0);
  });

  it("clamps video duration to the model range", () => {
    const g = fresh();
    const v = T.add_model_node(g, { modelId: HAILUO, durationSeconds: 99 }) as { nodeId: string };
    assert.equal(g.nodes.find((n) => n.id === v.nodeId)?.data.durationSeconds, 15);
  });

  it("replaces a single-input edge by logging remove then add", () => {
    const g = fresh();
    const a = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    const b = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    const v = T.add_model_node(g, { modelId: HAILUO }) as { nodeId: string };
    T.connect(g, { sourceId: a.nodeId, targetId: v.nodeId, targetPort: "startImage" });
    T.connect(g, { sourceId: b.nodeId, targetId: v.nodeId, targetPort: "startImage" });
    assert.deepEqual(g.ops.slice(-3).map((o) => o.kind), ["add_edge", "remove_edge", "add_edge"]);
    assert.equal(g.edges.length, 1);
    assert.equal(g.edges[0]?.source, b.nodeId);
  });

  it("deletes a node with its edges but refuses a running node", () => {
    const running: CanvasNode = {
      id: "busy",
      type: "model",
      position: { x: 0, y: 0 },
      data: { modelId: SEEDREAM, status: "running" },
    };
    const g = fresh([running]);
    assert.ok("error" in T.delete_node(g, { nodeId: "busy" }));

    const p = T.add_prompt_node(g, { text: "x" }) as { nodeId: string };
    const m = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    T.connect(g, { sourceId: p.nodeId, targetId: m.nodeId, targetPort: "prompt" });
    T.delete_node(g, { nodeId: p.nodeId });
    assert.equal(g.edges.length, 0);
    assert.equal(g.ops.at(-1)?.kind, "remove_node");
  });

  it("updates prompt and text on the right node types", () => {
    const g = fresh();
    const p = T.add_prompt_node(g, { text: "x" }) as { nodeId: string };
    const m = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    assert.ok(!("error" in T.update_node(g, { nodeId: p.nodeId, text: "y" })));
    assert.ok("error" in T.update_node(g, { nodeId: p.nodeId, prompt: "y" }));
    assert.ok(!("error" in T.update_node(g, { nodeId: m.nodeId, prompt: "z" })));
    assert.equal(g.nodes.find((n) => n.id === p.nodeId)?.data.text, "y");
    assert.equal(g.nodes.find((n) => n.id === m.nodeId)?.data.prompt, "z");
  });

  it("wires the prompt and a reference image in the same add_model_node call", () => {
    const g = fresh();
    const media = T.add_media_node(g, { assetId: "char-1" }) as { nodeId: string };
    const created = T.add_model_node(g, {
      modelId: SEEDREAM,
      promptText: "front view of the bottle",
      wires: [{ sourceId: media.nodeId, targetPort: "refImages" }],
    }) as { nodeId: string; promptNodeId: string; error?: string };

    assert.equal(created.error, undefined);
    assert.equal(
      g.nodes.find((node) => node.id === created.promptNodeId)?.data.text,
      "front view of the bottle",
    );
    assert.equal(g.edges.length, 2);
    assert.ok(
      g.edges.some(
        (edge) =>
          edge.source === created.promptNodeId &&
          edge.target === created.nodeId &&
          edge.targetHandle === "prompt",
      ),
    );
    assert.ok(
      g.edges.some(
        (edge) =>
          edge.source === media.nodeId &&
          edge.target === created.nodeId &&
          edge.targetHandle === "refImages",
      ),
    );
  });

  it("adds a media node only for a known asset", () => {
    const g = fresh();
    assert.ok("error" in T.add_media_node(g, { assetId: "missing" }));
    const res = T.add_media_node(g, { assetId: "char-1" }) as { nodeId: string };
    assert.equal(g.nodes.find((n) => n.id === res.nodeId)?.data.mediaUrl, asset.url);
  });

  it("stops adding nodes after the per-turn limit", () => {
    const g = fresh();
    for (let i = 0; i < CANVAS_AGENT_MAX_ADDED_NODES; i++) T.add_prompt_node(g, { text: `${i}` });
    assert.ok("error" in T.add_prompt_node(g, { text: "one more" }));
  });

  it('arranges only the selected group and fits its members', () => {
    const g = fresh([{id:'outside',type:'prompt',position:{x:0,y:0},data:{text:'stay'}},{id:'inside',type:'prompt',position:{x:0,y:0},data:{text:'move'}}]);
    T.group_nodes(g,{nodeIds:['inside'],title:'Selected'});
    const groupId=g.groups[0].id;
    T.arrange_layout(g,{groupId});
    assert.deepEqual(g.nodes[0].position,{x:0,y:0});
    assert.ok(g.nodes[1].position.y>190);
    assert.deepEqual(g.fitViewNodeIds,['inside']);
    assert.ok(T.arrange_layout(g,{groupId:'unknown'}).error);
  });

  it("arranges nodes left to right by dependency", () => {
    const g = fresh();
    // Added right-to-left so the layout has to move them.
    const v = T.add_model_node(g, { modelId: HAILUO }) as { nodeId: string };
    const i = T.add_model_node(g, { modelId: SEEDREAM }) as { nodeId: string };
    const p = T.add_prompt_node(g, { text: "x" }) as { nodeId: string };
    T.connect(g, { sourceId: p.nodeId, targetId: i.nodeId, targetPort: "prompt" });
    T.connect(g, { sourceId: i.nodeId, targetId: v.nodeId, targetPort: "startImage" });
    T.arrange_layout(g);
    const x = (id: string) => g.nodes.find((n) => n.id === id)!.position.x;
    assert.ok(x(p.nodeId) < x(i.nodeId));
    assert.ok(x(i.nodeId) < x(v.nodeId));
    assert.ok(g.ops.some((o) => o.kind === "move_node"));
  });

  it("ask_user stores one question with deduped options and rejects a second ask", () => {
    const g = fresh();
    assert.ok(T.ask_user(g, { question: "Which?", options: ["A", "A", " "] }).error);
    assert.equal(T.ask_user(g, { question: "Which?", options: ["A", "B", "A"] }).ok, true);
    assert.deepEqual(g.question, {
      question: "Which?",
      options: [
        { id: "opt-1", label: "A" },
        { id: "opt-2", label: "B" },
      ],
      allowMultiple: false,
      allowOther: true,
    });
    assert.ok(T.ask_user(g, { question: "Again?", options: ["C", "D"] }).error);
  });

  it("ask_user refuses to offer a talking head when the user asked for an explainer", () => {
    const options = ["Talking Head video of Jim explaining source code", "Multi-scene animated explainer"];
    const asked = { ...fresh(), userMessage: "Use jim create explainer explain what is source code" };
    assert.ok(T.ask_user(asked, { question: "How?", options }).error);
    assert.equal(asked.question, undefined);

    const zh = { ...fresh(), userMessage: "用 Jim 做一條解說片" };
    assert.ok(T.ask_user(zh, { question: "點做？", options: ["Jim 口播", "動畫解說"] }).error);

    const wantsTalkingHead = { ...fresh(), userMessage: "Jim talking head explainer about source code" };
    assert.equal(T.ask_user(wantsTalkingHead, { question: "How?", options }).ok, true);
  });

  it("batch_delete_nodes removes an entire 14-node expanded Explainer in one step and rolls back on error", () => {
    const expandedIds = [
      "exp-020dc4-ref-1",
      "exp-020dc4-frame-1",
      "exp-020dc4-frame-2",
      "exp-020dc4-frame-3",
      "exp-020dc4-video-1",
      "exp-020dc4-video-2",
      "exp-020dc4-video-3",
      "exp-020dc4-voice-1",
      "exp-020dc4-voice-2",
      "exp-020dc4-voice-3",
      "exp-020dc4-mux-1",
      "exp-020dc4-mux-2",
      "exp-020dc4-mux-3",
      "exp-020dc4-concat-1",
    ];
    const initial: CanvasNode[] = [
      { id: "media-jim", type: "media", position: { x: 0, y: 0 }, data: { label: "Jim", mediaKind: "image", mediaUrl: asset.url } },
      ...expandedIds.map((id, i) => ({
        id,
        type: (id.includes("-ref-") ? "media" : "model") as CanvasNode["type"],
        position: { x: i * 10, y: 0 },
        data: id.includes("-ref-")
          ? { label: "參考圖 1", mediaKind: "image" as const, mediaUrl: asset.url }
          : { modelId: SEEDREAM, status: "idle" as const },
      })),
    ];
    const g = fresh(initial);

    // Unknown id in the list leaves all 15 nodes untouched.
    const bad = T.batch_delete_nodes(g, { nodeIds: [expandedIds[0]!, "exp-missing"] });
    assert.ok("error" in bad);
    assert.equal(g.nodes.length, 15);
    assert.equal(g.ops.length, 0);

    // Running node in the list also blocks partial deletion.
    g.nodes.find((n) => n.id === "exp-020dc4-video-2")!.data.status = "running";
    const busy = T.batch_delete_nodes(g, { nodeIds: expandedIds });
    assert.ok("error" in busy);
    assert.equal(g.nodes.length, 15);
    g.nodes.find((n) => n.id === "exp-020dc4-video-2")!.data.status = "idle";

    const ok = T.batch_delete_nodes(g, { nodeIds: expandedIds }) as { ok: boolean; deletedCount: number };
    assert.equal(ok.ok, true);
    assert.equal(ok.deletedCount, 14);
    assert.deepEqual(g.nodes.map((n) => n.id), ["media-jim"]);
    assert.equal(g.ops.filter((o) => o.kind === "remove_node").length, 14);
  });

  it("batch_update_nodes edits multiple nodes atomically and rolls back if any item fails", () => {
    const g = fresh();
    const p = T.add_prompt_node(g, { text: "old text" }) as { nodeId: string };
    const v = T.add_model_node(g, { modelId: HAILUO, prompt: "old motion", durationSeconds: 5 }) as { nodeId: string };
    const tts = T.add_model_node(g, {
      modelId: "scro:tts",
      prompt: "old line",
      toolParams: { language: "en", voicePreset: "brian" },
    }) as { nodeId: string };
    const opsBefore = g.ops.length;

    const failed = T.batch_update_nodes(g, {
      updates: [
        { nodeId: p.nodeId, text: "mutated" },
        { nodeId: tts.nodeId, toolParams: { language: "invalid-lang" } },
      ],
    });
    assert.ok("error" in failed);
    assert.equal(g.nodes.find((n) => n.id === p.nodeId)?.data.text, "old text");
    assert.equal(g.ops.length, opsBefore);

    const ok = T.batch_update_nodes(g, {
      updates: [
        { nodeId: p.nodeId, text: "new text" },
        { nodeId: v.nodeId, prompt: "new motion", durationSeconds: 10 },
        { nodeId: tts.nodeId, prompt: "new line", toolParams: { language: "yue", voicePreset: "alan" } },
      ],
    }) as { ok: boolean; updatedCount: number };
    assert.equal(ok.ok, true);
    assert.equal(ok.updatedCount, 3);
    assert.equal(g.nodes.find((n) => n.id === p.nodeId)?.data.text, "new text");
    assert.equal(g.nodes.find((n) => n.id === v.nodeId)?.data.durationSeconds, 10);
    assert.equal(
      (g.nodes.find((n) => n.id === tts.nodeId)?.data.toolParams as Record<string, unknown>)?.language,
      "yue",
    );
  });

  it("clears the edited node and every downstream preview so Run group regenerates them", () => {
    const done = { status: "completed" as const, outputUrl: "https://blob/x", lastJobId: "j" };
    const node = (id: string, modelId: string, extra = {}): CanvasNode => ({
      id,
      type: "model",
      position: { x: 0, y: 0 },
      data: { modelId, ...done, ...extra },
    });
    let n = 0;
    const g = createWorkingGraph({
      nodes: [
        node("exp-a-frame-1", "google:gemini-nano-banana-2.1", { prompt: "wood board" }),
        node("exp-a-video-1", HAILUO),
        node("exp-a-voice-1", "scro:tts"),
        node("exp-a-mux-1", "ffmpeg:audio-mux"),
        node("exp-a-concat-1", "ffmpeg:concat"),
      ],
      edges: [
        { id: "e1", source: "exp-a-frame-1", sourceHandle: "output", target: "exp-a-video-1", targetHandle: "startImage" },
        { id: "e2", source: "exp-a-video-1", sourceHandle: "output", target: "exp-a-mux-1", targetHandle: "video" },
        { id: "e3", source: "exp-a-voice-1", sourceHandle: "output", target: "exp-a-mux-1", targetHandle: "refAudio" },
        { id: "e4", source: "exp-a-mux-1", sourceHandle: "output", target: "exp-a-concat-1", targetHandle: "videos" },
      ],
      catalog: STATIC_CANVAS_MODELS,
      assets: [asset],
      nextId: () => `id${++n}`,
    });
    assert.ok(!("error" in T.update_node(g, { nodeId: "exp-a-frame-1", prompt: "blue board" })));
    const stale = g.ops.find((op) => op.kind === "mark_stale");
    assert.deepEqual(stale, {
      kind: "mark_stale",
      nodeIds: ["exp-a-frame-1", "exp-a-video-1", "exp-a-mux-1", "exp-a-concat-1"],
    });
    const byId = new Map(g.nodes.map((x) => [x.id, x]));
    assert.equal(byId.get("exp-a-video-1")?.data.outputUrl, "https://blob/x");
    assert.equal(byId.get("exp-a-video-1")?.data.staleOutputUrl, "https://blob/x");
    assert.equal(byId.get("exp-a-voice-1")?.data.staleOutputUrl, undefined);
    assert.equal(byId.get("exp-a-frame-1")?.data.prompt, "blue board");

    // Unwiring the voice changes what the mux renders, but the mux is already marked old.
    g.ops.length = 0;
    assert.ok(!("error" in T.disconnect(g, { edgeId: "e3" })));
    assert.equal(g.ops.filter((op) => op.kind === "mark_stale").length, 0);
  });

  it("batch_add_nodes builds and wires a multi-shot pipeline via local keys and rolls back on failure", () => {
    const g = fresh();

    // Bad wire targetPort on the last node rolls back earlier nodes in the same batch.
    const bad = T.batch_add_nodes(g, {
      nodes: [
        { key: "ref", assetId: "char-1" },
        { key: "img1", modelId: SEEDREAM, prompt: "shot 1", wires: [{ sourceId: "ref", targetPort: "videos" }] },
      ],
    });
    assert.ok("error" in bad);
    assert.doesNotMatch(String(bad.error), /Do not add this node again/);
    assert.equal(g.nodes.length, 0);
    assert.equal(g.ops.length, 0);
    assert.equal(g.addedNodes, 0);

    const ok = T.batch_add_nodes(g, {
      nodes: [
        { key: "ref", assetId: "char-1" },
        {
          key: "img1",
          modelId: SEEDREAM,
          promptText: "Mia holding mug front view",
          wires: [{ sourceId: "ref", targetPort: "refImages" }],
        },
        {
          key: "vid1",
          modelId: HAILUO,
          prompt: "slow push in",
          wires: [{ sourceId: "img1", targetPort: "startImage" }],
        },
        {
          key: "img2",
          modelId: SEEDREAM,
          prompt: "Mia sipping coffee side view",
          wires: [{ sourceId: "ref", targetPort: "refImages" }],
        },
        {
          key: "vid2",
          modelId: HAILUO,
          prompt: "gentle pan",
          wires: [{ sourceId: "img2", targetPort: "startImage" }],
        },
        {
          key: "concat",
          modelId: "ffmpeg:concat",
          wires: [
            { sourceId: "vid1", targetPort: "videos" },
            { sourceId: "vid2", targetPort: "videos" },
          ],
        },
      ],
    }) as { ok: boolean; addedCount: number; created: Array<{ key?: string; nodeId: string }> };

    assert.equal(ok.ok, true);
    // 1 media + (1 image + 1 prompt) + 1 video + 1 image + 1 video + 1 concat = 7 nodes.
    assert.equal(ok.addedCount, 7);
    assert.equal(g.nodes.length, 7);
    const concatId = ok.created.find((c) => c.key === "concat")!.nodeId;
    assert.equal(g.edges.filter((e) => e.target === concatId && e.targetHandle === "videos").length, 2);
  });

  it("exposes direct editing tools and keeps director replanning out of the assistant", () => {
    const tools = buildCanvasAgentTools(fresh());
    assert.equal(tools.replace_group, undefined);
    assert.ok(tools.update_director_clips);
    assert.deepEqual(Object.keys(tools).sort(), [...Object.keys(T).filter(key => key !== "replace_group"), ...Object.keys(EDIT_TOOL_HANDLERS), ...Object.keys(SEQUENCE_TOOL_HANDLERS), ...Object.keys(SMART_EDIT_TOOL_HANDLERS),
      'read_scdl', 'edit_scdl', 'validate_scdl', 'apply_scdl',
      'read_transcript', 'create_highlights', 'auto_punch', 'smart_broll', 'sound_design', 'beat_sync',
      'create_scene', 'duplicate_scene', 'estimate_workflow_cost', 'inspect_output',
      'save_creative_plan', 'update_project_memory', 'validate_workflow',
    ].sort());
  });
});

it('Assistant rejects removed presets and preserves upstream prompts', () => {
  const g = fresh();
  T.add_model_node(g, { modelId: SEEDREAM, promptText: 'Coffee' });
  const node = g.nodes.find(n => n.type === 'model')!;
  const apply = (key: string, overrideConnected = false) => T.update_node(g, {
    nodeId: node.id, template: { key, mode: 'append', overrideConnected },
  });
  assert.ok(apply('walk', true).error);
  assert.ok(apply('luxury').error);
  assert.ok(apply('luxury', true).error);
  assert.equal(node.data.prompt ?? '', '');
  assert.equal(node.data.toolParams?.promptEdited, undefined);
  assert.equal(node.data.toolParams?.promptTemplate, undefined);
  assert.equal(g.nodes.find(n => n.type === 'prompt')?.data.text, 'Coffee');
});

it('Assistant can discover, apply and restore every Talking Head motion template', async () => {
  const { buildResearchTools } = await import('./research-tools');
  const { templateKind, templates } = await import('@/service/canvas/core/prompt-templates');
  const search = buildResearchTools(process.env, fetch, STATIC_CANVAS_MODELS).search_prompt_library;
  for (const query of ['image', 'video', 'text', SEEDREAM]) {
    assert.deepEqual(await search.execute!({ query, listTemplates: true }, {toolCallId:'test', messages:[], context:{}}), []);
  }
  for (const [kind, count] of Object.entries({ avatar: 15 })) {
    const spec = STATIC_CANVAS_MODELS.find(m => templateKind(m) === kind)!;
    const groups = templates[templateKind(spec)!];
    const result = await search.execute!({ query: spec.id, listTemplates: true }, {toolCallId:'test', messages:[], context:{}});
    assert.deepEqual(result, groups);
    const items = groups.flatMap(group => group.items);
    assert.equal(items.length, count);
    assert.equal(new Set(items.map(item => item.key)).size, count);
    const g = fresh([{id:'target',type:'model',position:{x:0,y:0},data:{modelId:spec.id, prompt:'Keep transcript'}}]);
    for (const {key, prompt} of items) {
      const input = {nodeId:'target', template:{key, mode:'replace' as const}};
      const talkingHead = spec.id === 'scro:talking-head-clip';
      const before = g.nodes[0].data.prompt;
      assert.equal(T.update_node(g,input).error, undefined, key);
      assert.equal(g.nodes[0].data.prompt, talkingHead ? before : prompt);
      const detail = T.get_node_detail(g,input);
      assert.equal((detail.toolParams as Record<string, unknown>)[kind === 'avatar' ? 'avatarTemplate' : 'promptTemplate'], key);
      T.update_node(g,{nodeId:'target', prompt:'edited'});
      assert.equal(T.batch_update_nodes(g,{updates:[input]}).error, undefined);
      assert.equal(g.nodes[0].data.prompt, talkingHead ? 'edited' : prompt);
    }
  }
});

it('Assistant uses model-specific HeyGen motion levels and allows overrides', () => {
  for (const model of ['avatar-iv', 'heygen-avatar-6', 'heygen-avatar-6-turbo']) {
    const g = fresh([{ id:'avatar', type:'model', position:{x:0,y:0}, data:{modelId:`openrouter:heygen/${model}`} }]);
    const nodeId = 'avatar';
    const level = () => (T.get_node_detail(g, {nodeId}).toolParams as Record<string, unknown>).expressiveness;
    const iv = model === 'avatar-iv';
    assert.ok(T.update_node(g,{nodeId, template:{key:'walk', mode:'replace'}}).error);
    assert.ok(T.update_node(g,{nodeId, toolParams:{expressiveness:iv?'less':'high'}}).error);
    const override = iv ? 'medium' : 'less';
    assert.equal(T.update_node(g,{nodeId, toolParams:{expressiveness:override}}).error, undefined);
    assert.equal(level(), override);
  }
});
