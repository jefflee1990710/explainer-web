import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HAILUO_3_VIDEO_MODEL,
  HEYGEN_AVATAR_IV_VIDEO_MODEL,
  NANO_BANANA_2_1_IMAGE_MODEL,
  OPENROUTER_PRICE_MARKUP,
  SEEDREAM_5_PRO_IMAGE_MODEL,
  markedUpOpenRouterUsd,
  openRouterImageUserUsd,
  openRouterVideoUserPerSecondUsd,
  openRouterVideoUserUsd,
} from "@/service/openrouter/media-price";

describe("OpenRouter media price markup", () => {
  it("uses the shared standard rate except where a model has its own policy", () => {
    assert.equal(OPENROUTER_PRICE_MARKUP, 1.8);
    assert.equal(markedUpOpenRouterUsd(0.09), 0.162);
    assert.equal(markedUpOpenRouterUsd(0.13), 0.234);
    assert.equal(markedUpOpenRouterUsd(0.05), 0.09);
  });

  it("charges standard markup on Seedream output and references", () => {
    const model = "openrouter:bytedance-seed/seedream-5-5";
    assert.equal(openRouterImageUserUsd(model, { resolution: "1k", referenceImages: 8 }), 0.1512);
    assert.equal(openRouterImageUserUsd(model, { resolution: "2k" }), 0.063);
    assert.equal(openRouterImageUserUsd("bytedance-seed/seedream-5-0-flash", { referenceImages: 8 }), 0.0324);
  });

  it("prices Seedream 5.0 Pro at the 2K high-resolution SKU and bills each reference image", () => {
    assert.equal(openRouterImageUserUsd(SEEDREAM_5_PRO_IMAGE_MODEL, { resolution: "1k" }), 0.081);
    assert.equal(openRouterImageUserUsd(SEEDREAM_5_PRO_IMAGE_MODEL, { resolution: "2k" }), 0.162);
    assert.equal(
      openRouterImageUserUsd(SEEDREAM_5_PRO_IMAGE_MODEL, { resolution: "2k", referenceImages: 1 }),
      0.1674,
    );
    assert.equal(openRouterImageUserUsd("bytedance-seed/seedream-5-0-lite"), 0.0525);
  });

  it("prices Nano Banana 2.1 from the published output-token counts", () => {
    assert.equal(openRouterImageUserUsd(NANO_BANANA_2_1_IMAGE_MODEL, { resolution: "1k" }), 0.0605);
    assert.equal(openRouterImageUserUsd("gemini-nano-banana-2.1", { resolution: "2k" }), 0.0907);
    assert.equal(openRouterImageUserUsd(NANO_BANANA_2_1_IMAGE_MODEL, { resolution: "4k" }), 0.2041);
  });

  it("prices Hailuo 3, HeyGen Avatar IV, and Wan 3.0 from their per-second SKUs", () => {
    assert.equal(openRouterVideoUserPerSecondUsd(HAILUO_3_VIDEO_MODEL, "2K"), 0.234);
    assert.equal(openRouterVideoUserUsd(HAILUO_3_VIDEO_MODEL, { durationSeconds: 5 }), 1.17);
    assert.equal(
      openRouterVideoUserUsd(HAILUO_3_VIDEO_MODEL, { durationSeconds: 5, referenceImages: 1 }),
      1.242,
    );
    assert.equal(openRouterVideoUserPerSecondUsd(HEYGEN_AVATAR_IV_VIDEO_MODEL), 0.09);
    assert.equal(openRouterVideoUserUsd(HEYGEN_AVATAR_IV_VIDEO_MODEL, { durationSeconds: 10 }), 0.9);
    assert.equal(openRouterVideoUserPerSecondUsd("alibaba/wan-3.0"), 0.09);
  });

  it("prices Muse Video 2 output at the published 720p rate rather than the fallback model", () => {
    assert.equal(openRouterVideoUserPerSecondUsd("meta/muse-video-2"), 0.144);
    assert.equal(openRouterVideoUserPerSecondUsd("openrouter:meta/muse-video-2", "720p"), 0.144);
    // 4 and 30 seconds cover both supported duration boundaries; references have no image SKU.
    assert.equal(openRouterVideoUserUsd("meta/muse-video-2", { durationSeconds: 4 }), 0.576);
    assert.equal(
      openRouterVideoUserUsd("meta/muse-video-2", {
        durationSeconds: 30,
        resolution: "720p",
        referenceImages: 20,
      }),
      4.32,
    );
  });

  it("turns Seedance 2.0 video tokens at 720p into a per-second price", () => {
    // 1280×720×24/1024 = 21600 tokens/s × $0.000007 = $0.1512, then × 2.
    assert.equal(openRouterVideoUserPerSecondUsd("bytedance/seedance-2.0", "720p"), 0.3024);
    assert.equal(
      openRouterVideoUserUsd("bytedance/seedance-2.0", { durationSeconds: 15, resolution: "720p" }),
      4.536,
    );
  });
});
