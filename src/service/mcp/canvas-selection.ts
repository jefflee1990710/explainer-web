import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { McpApiKey } from "@/model/mcp";

export const instructions = `At the start of each conversation call list_canvases. Ask the user to choose by title or create a named canvas, even if there is only one. Never choose automatically. Wait for their reply before select_canvas or create_canvas; stop on cancellation. Pass the returned canvasSelection only in this conversation, never display it. Ask again on switch or expiration. When shared is true, explain that collaborators will see outputs before starting. Read-only account and library queries are available immediately. Legacy changes to account resources remain global. Ask before destructive changes and confirm spending separately.`;
export const selectionField = {
  canvasSelection: z
    .string()
    .max(256)
    .optional()
    .describe(
      "Required for creation. Ask the user first, then use select_canvas or create_canvas. Never guess.",
    ),
};
const exempt = new Set([
  "list_canvases",
  "select_canvas",
  "create_canvas",
  "get_account",
  "list_folders",
  "list_videos",
  "get_video",
  "list_characters",
  "get_character",
  "list_styles",
  "list_skills",
  "list_products",
  "list_tasks",
  "preview_video",
  "list_wardrobe_catalog",
  "list_wardrobe_combinations",
  "list_hair_styles",
  "search_looks",
  "search_styles",
  "list_custom_wardrobe",
  "list_life_page",
  "list_life_shots",
  "list_life_post_templates",
  "list_life_poses",
  "search_life_scenes",
  "list_bookend_videos",
  "list_edit_templates",
  "canvas_catalog",
  "canvas_library",
  "canvas_operations",
  "canvas_workflows",
]);
export const needsCanvas = (name: string) => !exempt.has(name);

export function signingSecret() {
  const secret = process.env.MCP_CANVAS_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  if (!secret) throw Error("Canvas selection signing is not configured");
  return secret;
}
function signature(key: McpApiKey, body: string) {
  return createHmac("sha256", signingSecret())
    .update(JSON.stringify(["canvas-v1", key._id, key.clerkUserId, body]))
    .digest("base64url");
}
export function selection(key: McpApiKey, id: string, now = Date.now()) {
  const body = `${id}.${now + 8 * 3600000}`;
  return `${body}.${signature(key, body)}`;
}
export function selectedId(key: McpApiKey, token: unknown) {
  if (typeof token !== "string" || !/^[a-f0-9]{24}\.\d{8,15}\.[\w-]{43}$/.test(token)) return null;
  const [id, expires, mac] = token.split(".");
  if (Number(expires) <= Date.now()) return null;
  return timingSafeEqual(Buffer.from(mac), Buffer.from(signature(key, `${id}.${expires}`))) ? id : null;
}

export async function choices(user: string, offset = 0) {
  const { listCanvasProjects } = await import("@/service/canvas/use-cases/projects");
  const projects = await listCanvasProjects(user);
  return {
    instruction: "Ask which canvas to select, or ask for a new title. Wait for the answer.",
    canvases: projects
      .slice(offset, offset + 25)
      .map(({ _id, title, updatedAt, clerkUserId }) => ({
        id: String(_id),
        title,
        updatedAt,
        owned: clerkUserId === user,
      })),
    nextOffset: offset + 25 < projects.length ? offset + 25 : null,
    tools: ["select_canvas", "create_canvas"],
  };
}
