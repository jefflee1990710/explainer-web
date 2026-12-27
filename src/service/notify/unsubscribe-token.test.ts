import assert from "node:assert/strict";
import { test } from "node:test";
import { readUnsubscribeToken, signUnsubscribeToken } from "./unsubscribe-token";

test("unsubscribe token round-trips and rejects tampering", () => {
  process.env.CRON_SECRET = "test-unsubscribe-secret";
  const token = signUnsubscribeToken("uid-1", "Ada@Example.com");
  assert.ok(token);
  assert.deepEqual(readUnsubscribeToken(token), { u: "uid-1", e: "ada@example.com" });
  assert.equal(readUnsubscribeToken(`${token}x`), null);
  assert.equal(readUnsubscribeToken("not-a-token"), null);
});
