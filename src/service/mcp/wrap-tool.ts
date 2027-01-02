import { choices, needsCanvas, selectedId } from "./canvas-selection";
import { readOwnedCanvas } from "@/service/canvas/use-cases/graph-edit";
import { attachOutput } from "./canvas-outputs";
import { ObjectId } from "mongodb";
import { mcpToolCallsCollection } from "@/dao/mcp-tool-calls";
import type { McpApiKey } from "@/model/mcp";
import type { AppUser } from "@/model/user";
import { toolInvocation } from "@/service/mcp/wallet-usage";

// Create the row before downstream work so even early and delayed refunds can update it.
export function wrapTool<TArgs>(
  user: AppUser,
  apiKey: McpApiKey,
  tool: string,
  fn: (args: TArgs) => Promise<unknown>,
) {
  return async (args: TArgs) => {
    const started = Date.now();
    const callId = new ObjectId();
    const { clerkUserId } = user;
    const gated = needsCanvas(tool);
    const canvasId = gated
      ? selectedId(apiKey, (args as { canvasSelection?: unknown })?.canvasSelection)
      : null;
    try {
      const calls = await mcpToolCallsCollection();
      await calls.insertOne({
        _id: callId,
        clerkUserId,
        apiKeyId: apiKey._id,
        tool,
        ...(canvasId && { canvasId }),
        ok: false,
        latencyMs: 0,
        chargedUsd: 0,
        createdAt: new Date(started),
      });
    } catch (error) {
      console.error("MCP usage log insert failed", error);
      if (canvasId)
        return {
          content: [{ type: "text" as const, text: "Cannot record canvas target. Try again later." }],
          isError: true as const,
        };
    }

    let failure: string | undefined;
    try {
      if (gated && (!canvasId || !(await readOwnedCanvas(clerkUserId, canvasId)))) {
        failure = "CANVAS_SELECTION_REQUIRED";
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ code: failure, ...(await choices(clerkUserId)) }),
            },
          ],
          isError: true as const,
        };
      }
      // Never forward the selection receipt to actions, providers, or storage.
      const input = { ...args };
      delete (input as { canvasSelection?: unknown }).canvasSelection;
      const result = await toolInvocation.run({ clerkUserId, callId, canvasId }, fn, input);
      const sync =
        canvasId && !tool.startsWith("canvas_")
          ? await attachOutput(clerkUserId, canvasId, callId, tool, result, input).catch(() => ({
              status: "delivery_not_recorded",
              warning: "Creation succeeded; do not resubmit.",
            }))
          : undefined;
      const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
      return {
        content: [
          { type: "text" as const, text },
          ...(sync ? [{ type: "text" as const, text: JSON.stringify(sync) }] : []),
        ],
      };
    } catch (error) {
      failure = error instanceof Error ? error.message : "Tool failed";
      return { content: [{ type: "text" as const, text: failure }], isError: true as const };
    } finally {
      // Never overwrite the net amount, including when only part of a batch succeeded.
      const latencyMs = Date.now() - started;
      try {
        const calls = await mcpToolCallsCollection();
        await calls.updateOne(
          { _id: callId, clerkUserId },
          {
            $set: { ok: failure === undefined, latencyMs, ...(failure !== undefined && { error: failure }) },
          },
        );
      } catch (error) {
        console.error("MCP usage log completion failed", error);
      }
    }
  };
}

// Server actions return `{ ok: false, error }`. Tools throw so wrapTool logs the failure.
export function unwrap<T extends { ok: boolean; error?: string }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(result.error || "Tool failed");
  return result as Extract<T, { ok: true }>;
}
