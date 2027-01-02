import { test } from "node:test";
import assert from "node:assert/strict";
import { installPrompt } from "./install-prompt";

for (const locale of ["en", "zh-Hant", "zh-Hans"]) {
  test(`${locale}: only explicit opt-in with a fresh key includes credentials`, () => {
    const url = "https://www.scro.io/api/mcp";
    const key = "exp_live_fake_for_test";
    const safe = installPrompt(locale, url, key, false);
    assert.equal(installPrompt(locale, url, null, true), safe);
    assert.match(safe, /OAuth/);
    assert.doesNotMatch(safe, /exp_live_|Bearer/);
    const manual = installPrompt(locale, url, key, true);
    assert.ok(manual.includes(`Authorization: Bearer ${key}`));
    assert.doesNotMatch(manual, /OAuth/);
    for (const prompt of [safe, manual]) {
      assert.ok(prompt.includes(url));
      assert.match(prompt, /Streamable HTTP/);
      assert.match(prompt, /list_canvases/);
    }
  });
}
