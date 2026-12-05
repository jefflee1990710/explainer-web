import assert from "node:assert/strict";
import { test } from "node:test";
import { BSON } from "mongodb";
import { canvasNodeSchema } from "./canvas";

test("BSON unset execution fields remain saveable after reading a node", () => {
  const stored = BSON.deserialize(BSON.serialize({
    id: "node", type: "prompt", position: { x: 1, y: 2 },
    data: { text: "Keep my prompt", status: undefined, lastJobId: undefined,
      lastError: undefined, lastCostUsd: undefined, outputClearedAt: undefined },
  }, { ignoreUndefined: false }));
  assert.equal(stored.data.status, null);
  assert.deepEqual(canvasNodeSchema.parse(stored).data, { text: "Keep my prompt" });
});

test("null compatibility does not accept invalid non-null execution values", () => {
  assert.equal(canvasNodeSchema.safeParse({ id: "node", type: "prompt",
    position: { x: 0, y: 0 }, data: { status: "invalid" } }).success, false);
});
