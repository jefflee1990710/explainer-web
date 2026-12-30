// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { uxEventSchema, inferUxEventCategory } from "@/model/ux-event";
import { CanvasCreditTopupDialog } from "../canvas-credit-topup-dialog";
import {
  CANVAS_TOPUP_PACK_IDS,
  canvasTopupPaidHint,
  pickCanvasTopupPack,
} from "./canvas-credit-topup";

Object.assign(globalThis, { React });

test("Canvas funnel names pass the persisted event schema without private metadata", () => {
  for (const event of ["canvas_created", "node_added", "assistant_opened", "assistant_first_message", "run_clicked", "run_blocked_missing_input", "run_blocked_insufficient_credits", "first_generation_completed", "begin_checkout"]) {
    const result = uxEventSchema.parse({ event, category: inferUxEventCategory(event), source: "client", createdAt: new Date() });
    assert.equal(result.event, event);
    assert.equal(result.params, undefined);
  }
});

test("canvas top-up offers $5 $10 $20 $50 $100 and picks the smallest pack that covers the shortfall", () => {
  assert.deepEqual(CANVAS_TOPUP_PACK_IDS, ["pack5", "pack10", "pack20", "pack50", "pack100"]);
  assert.equal(pickCanvasTopupPack(2.311, 0.964), "pack5");
  assert.equal(pickCanvasTopupPack(12, 1), "pack20");
  assert.equal(pickCanvasTopupPack(80, 0), "pack100");
  assert.equal(pickCanvasTopupPack(undefined, undefined), "pack5");
});

test("paid close hint asks the user to click Run; dialog lists packs and does not promise auto retry", () => {
  assert.match(canvasTopupPaidHint(true), /再按.*Run/);
  assert.match(canvasTopupPaidHint(false), /Click Run/);
  const html = renderToStaticMarkup(
    <CanvasCreditTopupDialog
      isZh={false}
      requiredUsd={2.311}
      availableUsd={0.964}
      onClose={() => undefined}
      onPaid={() => undefined}
    />,
  );
  for (const label of ["$5", "$10", "$20", "$50", "$100", "Insufficient credits"]) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /\$500|\$1,000|automatically/);
  assert.match(html, /Click Run/);
});
