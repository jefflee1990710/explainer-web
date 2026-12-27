import { tool } from 'ai';
import { displayModelText } from '@/service/canvas/core/model-display';
import { z } from 'zod';
import { canvasAspectRatioSchema, type CanvasNode, type CanvasNodeData } from '@/model/canvas';
import { libraryAssetNodeDraft } from '@/service/canvas/core/character-node';
import { CANVAS_AGENT_TOOL_HANDLERS as H } from './tools';
import { addNode, agentModels, validateToolParamsForModel, type CanvasAgentWorkingGraph as Graph } from './working-graph';

const id = z.string().trim().min(1);
const title = id.max(120).optional();
const text = id.max(4000).optional();
const createSchema = z.object({
  title,
  imagePrompt: text.describe('Generate a still. With videoPrompt this becomes the opening frame.'),
  videoPrompt: text.describe('Generate a video. Omit for a still or voice only.'),
  imageModelId: id.optional(), videoModelId: id.optional(),
  aspectRatio: canvasAspectRatioSchema.optional(), durationSeconds: z.number().int().positive().optional(),
  characterId: id.optional().describe('Saved character ID from list_assets for visual reference and voice.'),
  narration: text.describe('Exact spoken words for scro:tts.'),
  language: z.enum(['yue', 'zh', 'en']).optional(),
  mux: z.boolean().optional().describe('Replace video audio with narration. Defaults to true when both exist.'),
}).strict();
const duplicateSchema = z.object({ groupId: id, title }).strict();
const voice = 'scro:tts';
const mux = 'ffmpeg:audio-mux';
type Role = 'image' | 'video' | 'voice' | 'mux' | 'character' | 'imageWriter' | 'videoWriter';
type Spec = Graph['catalog'][number];

function compatibleWriter(spec: Spec) {
  return spec.category === 'text' && spec.output.type === 'text' &&
    spec.inputs.some(p => p.id === 'prompt' && p.type === 'text') &&
    spec.inputs.every(p => !p.required || p.id === 'prompt');
}

export function writerSpec(g: Graph, character?: string) {
  const candidates = agentModels(g).filter(compatibleWriter);
  const score = (s: Spec) => (character && s.inputs.some(p => p.type === 'image' && p.maxConnections > 0) ? 2 : 0) +
    Number(/gemini.*flash/i.test(s.id));
  const spec = candidates.sort((a, b) => score(b) - score(a))[0];
  if (!spec) throw new Error('No compatible text prompt writer in the available catalog.');
  return spec;
}

// A writer only sees its own brief and the references wired directly to it.
function productionBrief(input: z.infer<typeof createSchema>, spec: Spec, mode: string, seconds: number, character?: string) {
  const still = spec.category === 'image';
  return [
    `Write one ${still ? 'opening still-image' : 'video-shot'} prompt for ${spec.name} (${displayModelText(spec.id)}), ${mode}, ${input.aspectRatio ?? (spec.supportsAspectRatio ? '9:16' : 'native framing')}. Shot length ${seconds}s.`,
    input.title && `Story beat: ${input.title}.`,
    input.imagePrompt && `Opening composition: ${input.imagePrompt}`,
    `Planned motion: ${input.videoPrompt}`,
    character && `Reference identity: ${character}. Keep face, hair, clothing, proportions and eyeline consistent.`,
    'Honor the supplied action, setting, mood, style, audience and message. Use these defaults only for unspecified details: natural live action, eye-level medium view, normal lens, focus on the subject with layered depth and safe margins. Soft daylight from camera left, gentle fill, neutral whites and cool slate shadows with warm highlights. Preserve material textures, colors, scale, object count, hand contact and scene geography.',
    still ? 'Describe one frozen starting pose, expression, object placement and light. Leave room in the direction of motion. No elapsed action, camera move, montage or panels.' :
      // The scene writer does not receive the assistant's video-prompt-authoring skill.
      `Open with one sentence: who, where, doing what and how the story resolves. Leave format settings out of the output. With a start frame, describe motion from it without redrawing it.
Write timed beats on separate lines from 0s to ${seconds}s without gaps or overlaps. Use opening, development and closing by default, one beat for a simple short action, more for longer stories. Start each line with a numeric range like 0–2s: then shot size, one subject-relative move with speed or locked camera, one main action and its visible result. Carry that result into the next beat. End on a precise final image.
Finish with these three labeled lines in order:
Look: style, light, color, texture and material motion.
Rules: one continuous shot, no cuts. Follow through changes of place. If cuts are explicitly requested, replace this rule with cuts only at marked beat boundaries. Preserve identity, wardrobe, prop count, scale, lighting and screen direction.
Avoid: only the few essential exclusions, last in the same prompt.`,
    still && 'Use unlabeled prose.',
    'Preserve requested legible wording and placement. Exclude added people, props, extra limbs, deformation, unrequested text, logos and watermarks. Omit audio directions for stills and unless explicitly requested and supported for video. Do not invent model controls.',
    'Output only the final generation prompt in English, with concrete, detailed visual directions appropriate to this model and this shot. No explanation, Markdown fences, JSON, alternatives or instructions to the user. Preserve any explicitly requested visible text or dialogue verbatim in its original language. Do not add speech to a visual-only prompt.',
  ].filter(Boolean).join('\n');
}

function model(g: Graph, modelId: string) {
  const spec = agentModels(g).find(m => m.id === modelId);
  if (!spec) throw new Error(`Unknown or unavailable model: ${modelId}. Check list_models.`);
  return spec;
}

function role(g: Graph, node: CanvasNode): Role {
  if (node.type === 'character') return 'character';
  if (node.type === 'model') {
    const spec = model(g, node.data.modelId ?? '');
    if (compatibleWriter(spec)) {
      const targets = g.edges.filter(e => e.source === node.id && e.targetHandle === 'prompt');
      const consumer = g.nodes.find(n => n.id === targets[0]?.target);
      const kind = consumer && model(g, consumer.data.modelId ?? '').category;
      if (targets.length !== 1 || !node.data.prompt?.trim() || (kind !== 'image' && kind !== 'video')) {
        throw new Error('Each scene writer needs a brief and one visual consumer.');
      }
      return kind === 'image' ? 'imageWriter' : 'videoWriter';
    }
    if (spec.id === voice && spec.output.type === 'audio') return 'voice';
    if (spec.id === mux && spec.output.type === 'video') return 'mux';
    if (spec.provider !== 'scro' && (spec.category === 'image' || spec.category === 'video') && spec.output.type === spec.category) return spec.category;
  }
  throw new Error(`Unsupported scene member: ${node.id}. Use native image, video, voice and mux nodes.`);
}

function check(result: Record<string, unknown>) {
  if (result.error) throw new Error(String(result.error));
}

// All handlers append to a draft. Publish nodes, wires and the group together only after validation.
function atomic(g: Graph, build: (draft: Graph) => string, copying = false): Record<string, unknown> {
  const draft: Graph = { ...g, nodes: [...g.nodes], edges: [...g.edges], groups: [...g.groups], ops: [] };
  try {
    const name = build(draft);
    const nodes = draft.nodes.slice(g.nodes.length);
    const ids: Partial<Record<Role, string>> = {};
    for (const node of nodes) {
      const key = role(draft, node);
      if (ids[key]) throw new Error(`Scene contains multiple ${key} nodes.`);
      ids[key] = node.id;
      if (key === 'character') continue;
      const spec = model(draft, node.data.modelId!);
      const error = validateToolParamsForModel(draft, spec.id, node.data.toolParams);
      if (error) throw new Error(error);
      for (const port of spec.inputs) {
        if (!port.required || (port.id === 'prompt' && node.data.prompt?.trim())) continue;
        if (!draft.edges.some(e => e.target === node.id && e.targetHandle === port.id)) {
          throw new Error(`${spec.id} requires ${port.id}.`);
        }
      }
    }
    if (ids.video) {
      for (const kind of ['image', 'video'] as const) {
        const target = nodes.find(n => n.id === ids[kind]);
        if (!target) continue;
        const writer = ids[`${kind}Writer`];
        if (!writer || target.data.prompt?.trim() || target.data.toolParams?.promptEdited ||
          !draft.edges.some(e => e.source === writer && e.target === target.id && e.targetHandle === 'prompt')) {
          throw new Error(`Each ${kind} needs its own connected writer without an inline override.`);
        }
        const writerSpec = model(draft, nodes.find(n => n.id === writer)!.data.modelId!);
        const refPort = writerSpec.inputs.find(p => p.type === 'image' && p.maxConnections > 0);
        if (ids.character && refPort && !draft.edges.some(e => e.source === ids.character && e.target === writer && e.targetHandle === refPort.id)) {
          throw new Error(`Missing character reference on ${kind} writer.`);
        }
      }
    }
    const outputNodeId = ids.mux ?? ids.video ?? ids.image ?? ids.voice;
    if (!outputNodeId) throw new Error('Provide imagePrompt, videoPrompt or narration.');
    const nodeIds = nodes.map(n => n.id);
    // A copied frame stays a frame even when it has just one member.
    const group = copying || nodeIds.length > 1
      ? H.group_nodes(draft, { title: name, nodeIds, color: ids.video || ids.image ? 'violet' : 'amber' })
      : undefined;
    if (group) check(group);
    g.nodes = draft.nodes;
    g.edges = draft.edges;
    g.groups = draft.groups;
    g.addedNodes = draft.addedNodes;
    g.ops.push(...draft.ops);
    return { ok: true, groupId: group?.groupId, nodeIds, outputNodeId,
      characterNodeId: ids.character, imageNodeId: ids.image, videoNodeId: ids.video,
      imageWriterNodeId: ids.imageWriter, videoWriterNodeId: ids.videoWriter,
      voiceNodeId: ids.voice, muxNodeId: ids.mux };
  } catch (error) {
    return { error: `Scene unchanged. ${error instanceof Error ? error.message : String(error)}` };
  }
}

function create(g: Graph, input: z.infer<typeof createSchema>) {
  const { imagePrompt, videoPrompt, narration, characterId, durationSeconds, aspectRatio } = input;
  if (!imagePrompt && input.imageModelId) throw new Error('imageModelId needs imagePrompt.');
  if (!videoPrompt && (input.videoModelId || durationSeconds)) throw new Error('Video settings need videoPrompt.');
  if (input.mux && !(videoPrompt && narration)) throw new Error('Mux needs video and narration.');
  if (input.language && !narration) throw new Error('Language needs narration.');
  let reference: string | undefined;
  if (characterId && (imagePrompt || videoPrompt)) {
    const asset = g.assets.find(a => a.source === 'character' && a.id === characterId);
    const option = g.characters.find(c => c.id === characterId);
    const url = asset?.url ?? option?.previewUrl ?? option?.portraitUrl ?? option?.fullBodyUrl;
    if (!option || !url) throw new Error(`Unknown or missing character reference: ${characterId}.`);
    const node = libraryAssetNodeDraft(asset ?? { id: characterId, source: 'character', name: option.name, mediaKind: 'image', url, createdAt: '' });
    const result = addNode(g, node.type, node.data);
    check(result);
    reference = result.nodeId as string;
  }
  const add = (params: Parameters<typeof H.add_model_node>[1]) => {
    const result = H.add_model_node(g, params);
    if (result.error && result.nodeId) throw new Error(`Failed to wire ${params.modelId}. Check the model input ports.`);
    check(result);
    return result.nodeId as string;
  };
  const beat = input.title || imagePrompt || videoPrompt || narration;
  const character = reference;
  const writer = videoPrompt ? writerSpec(g, character) : undefined;
  const videoSpec = videoPrompt ? model(g, input.videoModelId ?? 'openrouter:bytedance/seedance-2.5') : undefined;
  const length = durationSeconds ?? videoSpec?.defaultDurationSeconds ?? videoSpec?.minDurationSeconds;
  function visual(kind: 'image' | 'video', prompt: string, spec: Spec) {
    if (spec.category !== kind || spec.output.type !== kind || spec.provider === 'scro' || !spec.inputs.some(p => p.id === 'prompt' && p.type === 'text')) {
      throw new Error(`Expected a prompt-based ${kind} model, got ${spec.id}.`);
    }
    if (aspectRatio && (!spec.supportsAspectRatio || !spec.presets.includes(aspectRatio))) throw new Error(`Unsupported aspect ratio for ${spec.id}.`);
    const seconds = kind === 'video' ? durationSeconds : undefined;
    if (seconds && (spec.supportsDuration === false || seconds < (spec.minDurationSeconds ?? 1) || seconds > (spec.maxDurationSeconds ?? 0))) {
      throw new Error(`Unsupported duration for ${spec.id}.`);
    }
    const ports = kind === 'video' && imagePrompt ? ['startImage', 'refImages'] : ['refImages', 'startImage'];
    const targetPort = ports.find(key => spec.inputs.some(p => p.id === key && p.type === 'image'));
    if (reference && !targetPort) throw new Error(`${spec.id} has no image reference input.`);
    const wires = reference && targetPort ? [{ sourceId: reference, targetPort }] : [];
    if (writer) {
      if (!length) throw new Error('Choose a video model with a supported shot duration.');
      const port = writer.inputs.find(p => p.type === 'image' && p.maxConnections > 0);
      const writerId = add({ modelId: writer.id, label: `${kind === 'image' ? 'Still' : 'Motion'} brief · ${beat}`,
        prompt: productionBrief(input, spec, reference ? `using ${targetPort}` : 'text only', length,
          g.characters.find(c => c.id === characterId)?.name),
        wires: character && port ? [{ sourceId: character, targetPort: port.id }] : [],
      });
      wires.push({ sourceId: writerId, targetPort: 'prompt' });
    }
    const nodeId = add({ modelId: spec.id, label: `${kind === 'image' ? 'Still' : 'Shot'} · ${beat}`, prompt: writer ? '' : prompt, aspectRatio, durationSeconds: seconds, wires });
    return nodeId;
  }
  if (imagePrompt) reference = visual('image', imagePrompt, model(g, input.imageModelId ?? 'openrouter:bytedance-seed/seedream-5-5'));
  const video = videoPrompt && videoSpec && visual('video', videoPrompt, videoSpec);
  const audio = narration && add({ modelId: voice, label: `Narration · ${beat}`, prompt: narration, toolParams: {
    ...(characterId && { characterId }), ...(input.language && { language: input.language }),
  } });
  if (video && audio && input.mux !== false) {
    add({ modelId: mux, label: `Voiced shot · ${beat}`, toolParams: { ffmpegMixMode: 'replace' }, wires: [
      { sourceId: video, targetPort: 'video' }, { sourceId: audio, targetPort: 'refAudio' },
    ] });
  }
  return input.title ?? 'Scene';
}

// Copy only editable inputs. Drop all cached results, jobs, errors and costs.
function clean(data: CanvasNodeData): CanvasNodeData {
  const { label, mediaKind, mediaUrl, fileName, characterId, modelId, presetId, prompt, negativePrompt,
    aspectRatio, resolution, durationSeconds, seed, toolParams } = data;
  return { label, mediaKind, mediaUrl, fileName, characterId, modelId, presetId, prompt, negativePrompt,
    aspectRatio, resolution, durationSeconds, seed, toolParams: structuredClone(toolParams), status: 'idle' };
}

function duplicate(g: Graph, input: z.infer<typeof duplicateSchema>) {
  const group = g.groups.find(gr => gr.id === input.groupId);
  if (!group || group.kind !== 'custom') throw new Error('Choose a custom scene group.');
  const remap = new Map<string, string>();
  for (const id of group.memberIds) {
    const node = g.nodes.find(n => n.id === id);
    if (!node) throw new Error(`Missing member: ${id}.`);
    role(g, node);
    const result = addNode(g, node.type, clean(node.data));
    check(result);
    remap.set(id, result.nodeId as string);
  }
  // Retain incoming references, never the original scene's downstream reel connections.
  for (const edge of g.edges.filter(e => remap.has(e.target))) {
    check(H.connect(g, { sourceId: remap.get(edge.source) ?? edge.source, sourcePort: edge.sourceHandle,
      targetId: remap.get(edge.target)!, targetPort: edge.targetHandle }));
  }
  return input.title ?? `${group.title} (copy)`;
}

export function sceneTools(g: Graph) {
  return {
    create_scene: tool({
      description: 'Create one editable scene without running it. Multiple nodes are grouped automatically. For a single node, use group_nodes only if requested or part of a multi-scene layout. With videoPrompt, provide motion details and optionally imagePrompt for the opening composition. Each gets a separate visible text LLM writer. Edit imageWriterNodeId or videoWriterNodeId to revise briefs. Standalone stills use inline prompts. Keep spoken words in narration. For a reel pass each video scene outputNodeId as clips[].source to build_sequence.',
      inputSchema: createSchema,
      execute: async input => atomic(g, draft => create(draft, createSchema.parse(input))),
    }),
    duplicate_scene: tool({
      description: 'Copy a scene group with fresh IDs and no results. Edit returned node IDs with update_node. Use outputNodeId for the next sequence clip.',
      inputSchema: duplicateSchema,
      execute: async input => atomic(g, draft => duplicate(draft, duplicateSchema.parse(input)), true),
    }),
  };
}
