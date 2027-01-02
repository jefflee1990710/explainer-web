import { isPlannerCard } from '@/service/canvas/directors/explainer-planner';
// add_model_node: one model card, plus its prompt node and reference wires in the same call.
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { prepareMotionPatch } from './motion';
import { DIRECTOR_ERROR, isDirectorModel } from './director-policy';

import type { CanvasAspectRatio } from "@/model/canvas";
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import {
  CHARACTER_BLUEPRINT_MODEL_ID,
  emptyCharacterBlueprintData,
} from "@/service/canvas/core/character-blueprint";
import { SCRO_GROUP_MODEL_IDS } from "@/service/canvas-agent/scro-group-tool";
import {
  addNode,
  agentDefaultResolution,
  agentModels,
  clampDuration,
  validateToolParamsForModel,
  type CanvasAgentLinkHandlers,
  type CanvasAgentToolResult,
  type CanvasAgentWorkingGraph,
} from "@/service/canvas-agent/working-graph";

export type AddModelNodeInput = {
  label?: string;
  modelId: string;
  prompt?: string;
  promptText?: string;
  wires?: Array<{ sourceId: string; sourcePort?: string; targetPort: string }>;
  aspectRatio?: CanvasAspectRatio;
  durationSeconds?: number;
  toolParams?: Record<string, unknown>;
};

export function addModelNode(
  g: CanvasAgentWorkingGraph,
  handlers: Pick<CanvasAgentLinkHandlers, "connect">,
  input: AddModelNodeInput,
): CanvasAgentToolResult {
  if (isDirectorModel(input.modelId)) return { error: DIRECTOR_ERROR };
  if (findCanvasModel(input.modelId, g.catalog)?.hiddenInSidebar) {
    return { error: `${input.modelId} is not available for new assistant nodes. Use list_models.` };
  }
  if (SCRO_GROUP_MODEL_IDS.includes(input.modelId)) {
    return {
      error: `${input.modelId} is built as a visible node group. Call add_scro_group with tool "${input.modelId.slice("scro:".length)}" instead.`,
    };
  }
  const spec = agentModels(g).find((s) => s.id === input.modelId);
  if (!spec) {
    return { error: `Unknown model "${input.modelId}". Call list_models and use an exact id.` };
  }
  // A brief is edited inline and has no media ports. Do not create an orphan prompt.
  if (isPlannerCard(spec.id)) {
    if (input.wires?.length) return { error: 'Explainer Video requires an inline prompt, not wires.' };
    input = { ...input, prompt: input.prompt ?? input.promptText, promptText: undefined,
      toolParams: { ...input.toolParams,
        ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
        ...(input.durationSeconds !== undefined ? { duration: input.durationSeconds } : {}),
      }, aspectRatio: undefined, durationSeconds: undefined };
  }
  const paramError = validateToolParamsForModel(g, spec.id, input.toolParams);
  if (paramError) return { error: paramError };
  if (motionOutputType(spec.id)) {
    const data = { modelId: spec.id, aspectRatio: input.aspectRatio, durationSeconds: input.durationSeconds, toolParams: input.toolParams };
    const error = prepareMotionPatch({ modelId: spec.id }, data);
    if (error) return { error };
    // Check the requested duration before generic clamping can silently change the quote.
    const issues = nodeRestrictionIssues({ id: 'draft', type: 'model', position: { x: 0, y: 0 }, data }, [], spec, g.catalog, false);
    if (issues.length) return { error: issues.join(' | ') };
    input = { ...input, toolParams: data.toolParams };
  }
  const label = input.label?.trim() || (input.promptText ? `${spec.name} · ${input.promptText}` : undefined);
  const created = addNode(
    g,
    "model",
    spec.id === CHARACTER_BLUEPRINT_MODEL_ID
      ? { ...emptyCharacterBlueprintData(), label, prompt: input.prompt ?? "" }
      : {
          label,
          modelId: spec.id,
          presetId: spec.defaultPresetId,
          aspectRatio: spec.supportsAspectRatio ? (input.aspectRatio ?? "9:16") : undefined,
          resolution: agentDefaultResolution(spec),
          durationSeconds: clampDuration(spec, input.durationSeconds),
          prompt: input.prompt ?? "",
          ...(input.toolParams ? { toolParams: input.toolParams } : {}),
          status: "idle",
        },
  );
  if (created.error || typeof created.nodeId !== "string") return created;

  const nodeId = created.nodeId;
  const wireErrors: string[] = [];
  let promptNodeId: string | undefined;
  const promptText = input.promptText?.trim();
  if (promptText) {
    const promptNode = addNode(g, "prompt", { label: label ? `Brief · ${label}` : undefined, text: promptText });
    if (promptNode.error || typeof promptNode.nodeId !== "string") {
      wireErrors.push(String(promptNode.error ?? "Could not add the prompt node"));
    } else {
      promptNodeId = promptNode.nodeId;
      const linked = handlers.connect(g, {
        sourceId: promptNodeId,
        targetId: nodeId,
        targetPort: "prompt",
      });
      if (linked.error) wireErrors.push(String(linked.error));
    }
  }
  for (const wire of input.wires ?? []) {
    const linked = handlers.connect(g, {
      sourceId: wire.sourceId,
      ...(wire.sourcePort ? { sourcePort: wire.sourcePort } : {}),
      targetId: nodeId,
      targetPort: wire.targetPort,
    });
    if (linked.error) wireErrors.push(String(linked.error));
  }

  const node = g.nodes.find(n => n.id === nodeId)!;
  wireErrors.push(...nodeRestrictionIssues(node, g.edges, spec, g.catalog));
  return {
    ok: true,
    nodeId,
    ...(promptNodeId ? { promptNodeId } : {}),
    ...(wireErrors.length > 0
      ? {
          error: `Node ${nodeId} exists. Wires failed: ${wireErrors.join(" | ")}. Use connect to fix those wires. Do not add this node again.`,
        }
      : {}),
  };
}
