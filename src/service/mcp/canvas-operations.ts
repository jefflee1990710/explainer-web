import { z } from "zod";
import { buildCanvasAgentTools } from "@/service/canvas-agent/tools";
import { createWorkingGraph, type CanvasAgentWorkingGraph } from "@/service/canvas-agent/working-graph";

// Only graph-local commands. Billing, agent memory and conversation tools have separate lifecycles.
const allowed = new Set(
  `insert_edit trim_clip cut_ranges split_clip reorder_clips add_bgm add_text add_captions export_video set_director_finish build_sequence update_sequence clean_speech smart_reframe auto_bgm auto_sfx read_transcript create_highlights auto_punch smart_broll sound_design beat_sync read_scdl edit_scdl create_scene duplicate_scene validate_workflow estimate_workflow_cost get_execution_status get_canvas get_node_detail list_models list_assets add_prompt_node add_model_node add_scro_group add_media_node update_node connect disconnect delete_node detach_director update_director_clips update_explainer_settings update_settings update_group_nodes group_nodes update_group ungroup delete_group batch_delete_nodes batch_update_nodes batch_add_nodes arrange_layout`.split(
    " ",
  ),
);
export function operations(name?: string) {
  const tools = buildCanvasAgentTools(createWorkingGraph({ nodes: [], edges: [], assets: [], catalog: [] }));
  return [...allowed]
    .filter((k) => !name || name === k)
    .map((k) => ({
      name: k,
      description: k === "edit_scdl" ? "Validate and apply SCDL edits atomically." : tools[k].description,
      ...(name ? { input: z.toJSONSchema(tools[k].inputSchema as z.ZodType, { io: "input" }) } : {}),
    }));
}
export async function applyOperation(g: CanvasAgentWorkingGraph, name: string, input: unknown) {
  if (!allowed.has(name)) throw Error("Unknown canvas operation");
  const tools = buildCanvasAgentTools(g);
  async function execute(key: string, args: unknown) {
    const tool = tools[key];
    if (!tool.execute) throw Error("Operation unavailable");
    const parsed = (tool.inputSchema as z.ZodType).parse(args);
    const result = (await tool.execute(parsed, {
      toolCallId: crypto.randomUUID(),
      messages: [],
      context: undefined,
    })) as Record<string, unknown>;
    if (result.error || result.ok === false) throw Error(String(result.error || "Operation failed"));
    return result;
  }
  const result = await execute(name, input);
  if (name !== "edit_scdl") return result;
  const draft = { draftId: result.draftId };
  await execute("validate_scdl", draft);
  return execute("apply_scdl", draft);
}
