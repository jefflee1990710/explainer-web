import assert from "node:assert/strict";
import test from "node:test";
import { checkAgentAttachment, MAX_AGENT_PDF_BYTES } from "./canvas-agent-attachment-rules";

const check = (name: string, type = "", size = 10) => checkAgentAttachment({ name, type, size });

test("normalizes extension-only PDF and supported image files", () => {
  assert.deepEqual(check("Brief.PDF"), { ok: true, kind: "document", contentType: "application/pdf" });
  for (const [extension, contentType] of [["PNG", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"], ["webp", "image/webp"]]) {
    assert.deepEqual(check(`asset.${extension}`, "application/octet-stream"), { ok: true, kind: "image", contentType });
    assert.equal(check(`asset.${extension}`, contentType).ok, true);
  }
});

test("rejects mismatched MIME and unsupported files even alongside valid ones", () => {
  const results = [check("valid.pdf", "application/pdf"), check("bad.pdf", "image/png"), check("bad.png", "application/pdf"), check("text.txt", "text/plain"), check("bad.jpg", "image/png")];
  assert.equal(results[0].ok, true);
  for (const result of results.slice(1)) assert.deepEqual(result, { ok: false, error: "unsupportedAttachment" });
});

test("enforces PDF size at the 10 MB boundary before upload", () => {
  assert.equal(check("brief.pdf", "application/pdf", MAX_AGENT_PDF_BYTES).ok, true);
  assert.deepEqual(check("brief.pdf", "application/pdf", MAX_AGENT_PDF_BYTES + 1), { ok: false, error: "pdfTooLarge" });
  for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(check("brief.pdf", "application/pdf", size), { ok: false, error: "emptyAttachment" });
  }
});

test("keeps the existing 15 MB image upload limit", () => {
  assert.equal(check("image.png", "image/png", 15 * 1024 * 1024).ok, true);
  assert.deepEqual(check("image.png", "image/png", 15 * 1024 * 1024 + 1), { ok: false, error: "imageTooLarge" });
});
