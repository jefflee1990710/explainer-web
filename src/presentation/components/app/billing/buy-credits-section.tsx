"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { startPackCheckoutAction } from "@/presentation/actions/billing";
import { track } from "@/presentation/components/analytics/track";
import { useI18n } from "@/presentation/components/i18n-provider";
import { useAdhocBonusPercent } from "@/presentation/components/adhoc-bonus";
import { packCreditUsdWithBonus } from "@/service/billing/promo";
import { formatUsd } from "@/service/billing/usd";
import { CREDIT_PACKS, localizedPackName } from "@/service/billing/packs";
import { Spinner } from "@/presentation/components/spinner";
import type { PackId } from "@/model/billing-settings";

// Display the same bonus-adjusted grant as the checkout service.
export function BuyCreditsSection() {
  const { t, locale } = useI18n();
  const [packId, setPackId] = useState<PackId>("pack50");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const bonusPercent = useAdhocBonusPercent();
  const selected = CREDIT_PACKS[packId];

  async function onCheckout() {
    setSubmitting(true);
    setError("");
    const result = await startPackCheckoutAction(packId);
    if (!result.ok) {
      setSubmitting(false);
      setError(result.error);
      return;
    }
    track("begin_checkout", {
      currency: "USD",
      value: selected.amountUsd,
      item_id: selected.id,
      item_name: localizedPackName(selected, locale),
    });
    window.location.href = result.url;
  }

  return (
    <section className="@container min-w-0 rounded-3xl border border-[var(--studio-line)] bg-[var(--studio-panel)] p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">{t("billing.buyCreditsTitle")}</h2>
        {bonusPercent > 0 && <span className="rounded-full bg-[var(--studio-cyan-soft)] px-3 py-1 text-xs font-semibold">{t("signupPromo.packBonus", { bonus: bonusPercent })}</span>}
      </div>
      <p className="mt-1 text-sm text-muted">{t("billing.addCreditsBlurb")}</p>
      <fieldset disabled={submitting} className="mt-5 grid min-w-0 grid-cols-2 gap-2 @min-[435px]:grid-cols-3">
        <legend className="sr-only">{t("billing.choosePack")}</legend>
        {Object.values(CREDIT_PACKS).map(pack => (
          <label key={pack.id} className={`relative cursor-pointer rounded-xl border px-3 py-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 ${packId === pack.id ? "border-current bg-[var(--studio-cyan-soft)]" : "border-[var(--studio-line)] hover:bg-[var(--studio-fill)]"}`}>
            <input type="radio" name="billingPackId" value={pack.id} checked={packId === pack.id} onChange={() => { setPackId(pack.id); setError(""); }} className="sr-only" />
            {packId === pack.id && <CheckCircle2 size={15} aria-hidden className="absolute right-2 top-2" />}
            <span className="block text-lg font-bold">${pack.amountUsd.toLocaleString("en-US")}</span>
            <span className="block text-xs text-muted">{formatUsd(packCreditUsdWithBonus(pack.creditUsd, bonusPercent))} USD Credit</span>
          </label>
        ))}
      </fieldset>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
      <button type="button" disabled={submitting} onClick={() => void onCheckout()} className="mt-5 inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-lime px-4 py-2 text-sm font-bold text-[#12141c] transition-colors hover:bg-[var(--studio-teal-hover)] disabled:cursor-wait disabled:opacity-60">
        {t("billing.continueCheckoutPack", { amount: selected.amountUsd.toLocaleString("en-US") })}
        {submitting ? <Spinner className="h-4 w-4" /> : <ArrowRight size={17} aria-hidden />}
      </button>
    </section>
  );
}
