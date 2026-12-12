import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveUsersPage } from "./admin-users-pagination";

test("user pagination rejects malformed input and clamps to existing pages", () => {
  for (const value of [undefined, "", "0", "-1", "2.5", "1e3", "Infinity", "abc", "999999999999999999999"]) {
    assert.equal(resolveUsersPage(value, 120), 1);
  }
  assert.equal(resolveUsersPage("3", 120), 3);
  assert.equal(resolveUsersPage("999", 120), 3);
  assert.equal(resolveUsersPage("2", 0), 1);
  assert.equal(resolveUsersPage("2", 50), 1);
});
