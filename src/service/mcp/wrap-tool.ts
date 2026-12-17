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
    try {
      const calls = await mcpToolCallsCollection();
      await calls.insertOne({
        _id: callId, clerkUserId, apiKeyId: apiKey._id, tool,
        ok: false, latencyMs: 0, chargedUsd: 0, createdAt: new Date(started),
      });
    } catch (error) {
      console.error("MCP usage log insert failed", error);
    }

    let failure: string | undefined;
    try {
      const result = await toolInvocation.run({ clerkUserId, callId }, fn, args);
      const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
      return { content: [{ type: "text" as const, text }] };
    } catch (error) {
      failure = error instanceof Error ? error.message : "Tool failed";
      return { content: [{ type: "text" as const, text: failure }], isError: true as const };
    } finally {
      // Never overwrite the net amount, including when only part of a batch succeeded.
      const latencyMs = Date.now() - started;
      try {
        const calls = await mcpToolCallsCollection();
        await calls.updateOne({ _id: callId, clerkUserId }, {
          $set: { ok: failure === undefined, latencyMs, ...(failure !== undefined && { error: failure }) },
        });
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
