import assert from "node:assert/strict";
import { test } from "node:test";
import { CREDIT_PACKS } from "@/service/billing/packs";
import { PLANS } from "@/service/billing/plans";
import { adhocBonusPercent, checkoutPackCreditUsd, packCreditUsdWithBonus } from "@/service/billing/promo";
import { roundUsd4 } from "@/service/billing/usd";

test("new packs grant face value even with the retired bonus override", () => {
  const previous = process.env.ADHOC_CREDIT_BONUS_PERCENT;
  try {
    process.env.ADHOC_CREDIT_BONUS_PERCENT = "5";
    assert.equal(adhocBonusPercent(), 0);
    for (const pack of Object.values(CREDIT_PACKS)) {
      assert.equal(packCreditUsdWithBonus(pack.creditUsd, adhocBonusPercent()), pack.amountUsd);
    }
  } finally {
    if (previous === undefined) delete process.env.ADHOC_CREDIT_BONUS_PERCENT;
    else process.env.ADHOC_CREDIT_BONUS_PERCENT = previous;
  }
});

test("paid pack sessions retain their quoted bonus, not a recalculated current offer", () => {
  for (const pack of Object.values(CREDIT_PACKS)) {
    const base = pack.creditUsd;
    for (const percent of [0, 5, 12, 100]) {
      const quoted = roundUsd4(base * (100 + percent) / 100);
      assert.equal(checkoutPackCreditUsd(base, String(quoted)), quoted);
    }
  }
  for (const invalid of [undefined, "", "-1", "9", "10.001", "21", "NaN", "Infinity"]) {
    assert.equal(checkoutPackCreditUsd(10, invalid), 10);
  }
});

test("monthly subscription credits still include 10% extra", () => {
  for (const plan of Object.values(PLANS)) {
    assert.equal(plan.monthlyCreditUsd, roundUsd4(plan.amountUsd * 1.1));
  }
});
