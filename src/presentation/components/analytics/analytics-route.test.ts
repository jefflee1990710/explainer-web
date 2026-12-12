import assert from "node:assert/strict";
import { test } from "node:test";
import { analyticsPath, analyticsReferrer } from "./analytics-route";

test("analytics routes remove queries, fragments and private application identifiers", () => {
  assert.equal(analyticsPath("/app/canvas?canvasId=secret&prompt=private#node"), "/app/canvas");
  assert.equal(analyticsPath("/app/canvas/private-id"), "/app/canvas/[id]");
  assert.equal(analyticsPath("/sign-in?next=/app/canvas?canvasId=secret&email=a@b.com"), "/sign-in");
  assert.equal(analyticsPath("/pricing?utm_source=google"), "/pricing");
  assert.equal(analyticsReferrer("https://scro.io/app/canvas?canvasId=secret"), "https://scro.io/");
  assert.equal(analyticsReferrer("not a URL"), "");
});
