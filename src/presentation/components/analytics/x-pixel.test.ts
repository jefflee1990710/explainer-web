import assert from "node:assert/strict";
import { test } from "node:test";
import { trackXSignUp } from "./x-pixel";

test("trackXSignUp sends the Sign up event once with conversion_id and email", () => {
  const calls: unknown[][] = [];
  (globalThis as unknown as { window: { twq: (...args: unknown[]) => void } }).window = {
    twq: (...args: unknown[]) => {
      calls.push(args);
    },
  };

  trackXSignUp({ conversionId: "uid-1", email: "  a@b.c  " });
  trackXSignUp({ conversionId: "uid-2" });

  assert.deepEqual(calls, [
    ["event", "tw-rnvag-rojjh", { conversion_id: "uid-1", email_address: "a@b.c" }],
    ["event", "tw-rnvag-rojjh", { conversion_id: "uid-2" }],
  ]);
});
