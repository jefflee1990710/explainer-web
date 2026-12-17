"use client";

import { useState } from "react";
import { useI18n } from "@/presentation/components/i18n-provider";
import { startCheckoutAction, startPortalAction } from "@/presentation/actions/billing";
import { track } from "@/presentation/components/analytics/track";
import { PLANS } from "@/service/billing/plans";
import type { PlanId } from "@/model/subscription";

export function CheckoutButton({
  planId,
  label,
  variant = "accent",
}: {
  planId: PlanId;
  label: string;
  variant?: "accent" | "lime";
}) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    setError("");
    const result = await startCheckoutAction(planId);
    if (!result.ok) {
      setError(result.error);
      setPending(false);
      return;
    }
    const plan = PLANS[planId];
    track("begin_checkout", {
      currency: "USD",
      value: plan.amountUsd,
      item_id: plan.id,
      item_name: plan.name,
    });
    window.location.href = result.url;
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={pending}
        className={`min-h-11 w-full cursor-pointer rounded-xl px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${
          variant === "lime"
            ? "bg-lime text-[#12141c] hover:bg-[var(--studio-teal-hover)]"
            : "border border-[var(--studio-line)] bg-[var(--studio-fill)] hover:border-current"
        }`}
      >
        {pending ? t("billing.goingToCheckout") : label}
      </button>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

export function PortalButton({
  label,
  variant = "default",
}: {
  label?: string;
  variant?: "default" | "ghost";
} = {}) {
  const { t } = useI18n();
  const [error, setError] = useState("");

  async function onClick() {
    const result = await startPortalAction();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    window.location.href = result.url;
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void onClick()}
        className={
          variant === "ghost"
            ? "rounded-full border border-accent-ink/15 bg-transparent px-4 py-2 text-sm font-semibold text-accent-ink transition hover:bg-accent-ink/5"
            : "rounded-full border border-accent-ink/15 bg-paper px-4 py-2 text-sm font-semibold shadow-[3px_3px_0_0_rgba(198,242,75,0.7)]"
        }
      >
        {label || t("billing.manageSubscription")}
      </button>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
