import assert from "node:assert/strict";
import test from "node:test";
import { studioRouteSkeletonKind } from "./studio-route-skeleton-kind";

test("studioRouteSkeletonKind matches canvas home, editor, room, and library routes", () => {
  assert.equal(studioRouteSkeletonKind("/app"), "canvas-dashboard");
  assert.equal(studioRouteSkeletonKind("/app/canvas"), "canvas-dashboard");
  assert.equal(studioRouteSkeletonKind("/app/explainers"), "canvas-dashboard");
  assert.equal(studioRouteSkeletonKind("/app/videos/new"), "canvas-dashboard");
  assert.equal(studioRouteSkeletonKind("/app/canvas/674a1b2c3d4e5f6789012345"), "canvas-editor");
  assert.equal(studioRouteSkeletonKind("/app/room"), "room");
  assert.equal(studioRouteSkeletonKind("/app/room/abc"), "room");
  assert.equal(studioRouteSkeletonKind("/app/characters"), "library");
  assert.equal(studioRouteSkeletonKind("/app/videos"), "library");
  assert.equal(studioRouteSkeletonKind("/app/settings"), "library");
});
