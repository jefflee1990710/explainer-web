"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { getCreditSnapshotAction, startPackCheckoutAction } from "@/presentation/actions/billing";
import { track } from "@/presentation/components/analytics/track";
import { useAdhocBonusPercent } from "@/presentation/components/adhoc-bonus";
import { notifyCreditsChanged } from "@/presentation/components/app/billing/credits-changed";
import { openCheckoutPopup, waitForCheckoutPopup } from "@/presentation/components/app/billing/checkout-popup";
import { Spinner } from "@/presentation/components/spinner";
import { creditGrantLanded } from "@/service/billing/credit-gate";
import { CREDIT_PACKS, localizedPackName } from "@/service/billing/packs";
import { packCreditUsdWithBonus } from "@/service/billing/promo";
import { formatUsd } from "@/service/billing/usd";
import {
  CANVAS_TOPUP_PACK_IDS,
  canvasTopupPaidHint,
  pickCanvasTopupPack,
  type CanvasTopupPackId,
} from "./workspace/canvas-credit-topup";

const POLL_MS = 1_500;
const POLL_TRIES = 20;

async function waitForGrant(previousCreditUsd: number) {
  for (let i = 0; i < POLL_TRIES; i++) {
    const snap = await getCreditSnapshotAction();
    if (snap.ok && creditGrantLanded({ creditUsd: previousCreditUsd, subscribed: snap.subscribed }, snap)) return snap;
    await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
  }
  return getCreditSnapshotAction();
}

// Stay on the canvas: Stripe checkout opens in a popup, then the user reruns the node.
export function CanvasCreditTopupDialog({
  isZh,
  requiredUsd,
  availableUsd,
  onClose,
  onPaid,
}: {
  isZh: boolean;
  requiredUsd?: number;
  availableUsd?: number;
  onClose: () => void;
  onPaid: (creditUsd: number) => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const bonusPercent = useAdhocBonusPercent();
  const [packId, setPackId] = useState<CanvasTopupPackId>(() => pickCanvasTopupPack(requiredUsd, availableUsd));
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const t = (zh: string, en: string) => (isZh ? zh : en);
  const cost = requiredUsd == null ? "—" : formatUsd(requiredUsd);
  const balance = availableUsd == null ? "—" : formatUsd(availableUsd);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || waiting) return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, waiting]);

  async function finishPaid(previousCreditUsd: number) {
    const snap = await waitForGrant(previousCreditUsd);
    if (!snap.ok) {
      setError(snap.error);
      return false;
    }
    if (!creditGrantLanded({ creditUsd: previousCreditUsd, subscribed: snap.subscribed }, snap)) {
      setError(t("付款尚未入帳，請稍後再試。", "Payment has not landed yet. Try again in a moment."));
      return false;
    }
    notifyCreditsChanged(snap);
    onPaid(snap.creditUsd);
    return true;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWaiting(true);
    setError("");
    const previous = await getCreditSnapshotAction();
    const started = await startPackCheckoutAction(packId, { popup: true });
    if (!started.ok) {
      setWaiting(false);
      setError(started.error);
      return;
    }
    const pack = CREDIT_PACKS[packId];
    track("begin_checkout", {
      currency: "USD",
      value: pack.amountUsd,
      item_id: pack.id,
      item_name: localizedPackName(pack, isZh ? "zh-Hant" : "en"),
    });
    if (!started.url) {
      if (previous.ok) await finishPaid(previous.creditUsd);
      setWaiting(false);
      return;
    }
    const popup = openCheckoutPopup(started.url);
    if (!popup) {
      setWaiting(false);
      setError(t("請允許彈出視窗後再付款。", "Allow pop-ups, then try payment again."));
      return;
    }
    const status = await waitForCheckoutPopup(popup);
    if (status === "cancel") {
      setWaiting(false);
      return;
    }
    if (status === "closed") {
      const snap = await getCreditSnapshotAction();
      if (snap.ok && previous.ok && creditGrantLanded(previous, snap)) {
        notifyCreditsChanged(snap);
        onPaid(snap.creditUsd);
      }
      setWaiting(false);
      return;
    }
    if (previous.ok) await finishPaid(previous.creditUsd);
    setWaiting(false);
  }

  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!waiting) onClose();
      }}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto max-h-[90dvh] w-[min(92vw,440px)] overflow-auto rounded-2xl border border-white/15 bg-[#10141c] p-5 text-sm text-white backdrop:bg-black/70"
    >
      <h2 id={titleId} className="text-base font-semibold">
        {t("餘額不足", "Insufficient credits")}
      </h2>
      <p id={descriptionId} className="mt-2 text-white/75">
        {t(
          `本次需要 ${cost}，餘額 ${balance}。付款後請再按 Run。`,
          `This run needs ${cost}; ${balance} is available. After paying, click Run again.`,
        )}
      </p>
      {bonusPercent > 0 ? (
        <p className="mt-1 text-xs font-semibold text-[#c6f24b]">
          {t(`儲值包額外 ${bonusPercent}%`, `Packs include ${bonusPercent}% extra`)}
        </p>
      ) : null}
      <form onSubmit={(event) => void onSubmit(event)} className="mt-4 space-y-4">
        <fieldset disabled={waiting} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <legend className="sr-only">{t("選擇儲值金額", "Choose a top-up amount")}</legend>
          {CANVAS_TOPUP_PACK_IDS.map((id) => {
            const pack = CREDIT_PACKS[id];
            return (
              <label
                key={id}
                className={`cursor-pointer rounded-xl border px-3 py-3 ${
                  packId === id ? "border-[#c6f24b] bg-white/10" : "border-white/15 hover:bg-white/5"
                }`}
              >
                <input
                  type="radio"
                  name="canvasPackId"
                  value={id}
                  checked={packId === id}
                  onChange={() => setPackId(id)}
                  className="sr-only"
                />
                <span className="block text-lg font-bold">${pack.amountUsd}</span>
                <span className="block text-xs text-white/65">
                  {formatUsd(packCreditUsdWithBonus(pack.creditUsd, bonusPercent))} USD Credit
                </span>
              </label>
            );
          })}
        </fieldset>
        {waiting ? <p className="text-white/75">{t("等待付款完成…", "Waiting for payment…")}</p> : null}
        {error ? <p className="text-amber-300">{error}</p> : null}
        <p className="text-white/65">{canvasTopupPaidHint(isZh)}</p>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button type="button" onClick={onClose} disabled={waiting} className="min-h-11 px-2 disabled:opacity-60">
            {t("取消", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={waiting}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#c6f24b] px-4 font-semibold text-black disabled:opacity-60"
          >
            {waiting ? <Spinner className="h-4 w-4" /> : null}
            {t("付款加值", "Pay and add credits")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
