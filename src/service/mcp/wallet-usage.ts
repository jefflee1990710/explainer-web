import { AsyncLocalStorage } from "node:async_hooks";
import { ObjectId } from "mongodb";
import { mcpToolCallsCollection } from "@/dao/mcp-tool-calls";
import { toUsdUnits, USD_SCALE } from "@/service/billing/usd";

// Nested asynchronous work inherits only its originating tool invocation.
export const toolInvocation = new AsyncLocalStorage<{ clerkUserId: string; callId: ObjectId; canvasId?: string | null }>();

export function tagToolSpend(clerkUserId: string, key: string) {
  const invocation = toolInvocation.getStore();
  return invocation?.clerkUserId === clerkUserId ? `${key}:mcp:${invocation.callId}` : key;
}

// A saved spend key takes precedence over the current context (e.g. a later refresh).
export async function recordToolWalletDelta(clerkUserId: string, usd: number, key?: string) {
  const id = key?.match(/:mcp:([a-f0-9]{24})$/)?.[1];
  const current = toolInvocation.getStore();
  const callId = id ? new ObjectId(id) : !key && current?.clerkUserId === clerkUserId ? current.callId : undefined;
  if (!callId) return;

  try {
    const calls = await mcpToolCallsCollection();
    // Atomic integer-unit math keeps concurrent batch writes and late refunds additive.
    const units = { $round: [{ $multiply: ["$chargedUsd", USD_SCALE] }, 0] };
    await calls.updateOne({ _id: callId, clerkUserId }, [
      { $set: { chargedUsd: { $divide: [{ $max: [0, { $add: [units, toUsdUnits(usd)] }] }, USD_SCALE] } } },
    ]);
  } catch (error) {
    // A usage log failure must never cause an already committed wallet mutation to retry.
    console.error("MCP wallet usage update failed", error);
  }
}
