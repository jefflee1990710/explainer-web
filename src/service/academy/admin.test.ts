import assert from "node:assert/strict";
import test from "node:test";
import { isScroAdminEmail, SCRO_ADMIN_EMAIL } from "@/service/academy/admin";

test("isScroAdminEmail only accepts the two approved admin addresses", () => {
  assert.equal(isScroAdminEmail(SCRO_ADMIN_EMAIL), true);
  assert.equal(SCRO_ADMIN_EMAIL, "jeff.lee@thenovax.com");
  assert.equal(isScroAdminEmail("  Jeff.Lee@TheNovax.com  "), true);
  assert.equal(isScroAdminEmail("jeff.lee.1990710@gmail.com"), true);
  assert.equal(isScroAdminEmail("  Jeff.Lee.1990710@Gmail.com  "), true);
  assert.equal(isScroAdminEmail("someone@example.com"), false);
  assert.equal(isScroAdminEmail(""), false);
  assert.equal(isScroAdminEmail(null), false);
  assert.equal(isScroAdminEmail(undefined), false);
});
