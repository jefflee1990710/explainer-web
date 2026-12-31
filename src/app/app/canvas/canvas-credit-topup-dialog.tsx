"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { PAYMENT_STEPS } from "@/model/canvas-payment";
import { recordCanvasPaymentAction } from "@/presentation/actions/canvas-payment";
import { CanvasTopupExitSurvey } from "./canvas-topup-exit-survey";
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

type PaymentStep = (typeof PAYMENT_STEPS)[number];

async function recordStep(event: PaymentStep, attemptId: string, requiredUsd?: number, availableUsd?: number, packId?: CanvasTopupPackId) {
  try {
    return await recordCanvasPaymentAction(event, { attemptId, requiredUsd, availableUsd, packId });
  } catch {
    return false;
  }
}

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

  const attempt = useRef<string | undefined>(undefined);
  const phase = useRef<"idle" | "checkout" | "pending" | "done">("idle");
  const [exit, setExit] = useState<"claiming" | { attemptId: string } | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Strict Mode replays effects; only the first mount starts an attempt.
    if (attempt.current) return;
    attempt.current = globalThis.crypto?.randomUUID?.();
    if (attempt.current) void recordStep("canvas_topup_viewed", attempt.current, requiredUsd, availableUsd);
  }, [requiredUsd, availableUsd]);

  async function dismiss() {
    if (phase.current === "done" || phase.current === "checkout") return;
    const id = attempt.current;
    const surveyEligible = phase.current === "idle";
    phase.current = "done";
    if (!surveyEligible || !id) return onClose();
    // Remove the modal immediately. A stalled claim must not reopen it much later.
    setExit("claiming");
    let timer: number | undefined;
    const claimed = await Promise.race([
      recordStep("canvas_topup_dismissed", id, requiredUsd, availableUsd, packId),
      new Promise<boolean>((resolve) => { timer = window.setTimeout(() => resolve(false), 1500); }),
    ]);
    window.clearTimeout(timer);
    if (claimed) setExit({ attemptId: id });
    else onClose();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase.current !== "idle") return;
    phase.current = "checkout";
    setWaiting(true);
    setError("");
    const id = attempt.current;
    const record = (name: PaymentStep) => {
      if (id) void recordStep(name, id, requiredUsd, availableUsd, packId);
    };
    try {
      record("canvas_checkout_clicked");
      const previous = await getCreditSnapshotAction();
      const started = await startPackCheckoutAction(packId, { popup: true, canvasAttemptId: id });
      if (!started.ok) {
        record("canvas_checkout_failed");
        setError(started.error);
        return;
      }
      const pack = CREDIT_PACKS[packId];
      void Promise.resolve().then(() => track("begin_checkout", {
        currency: "USD",
        value: pack.amountUsd,
        item_id: pack.id,
        item_name: localizedPackName(pack, isZh ? "zh-Hant" : "en"),
      })).catch(() => {});
      let closed = false;
      if (started.url) {
        const popup = openCheckoutPopup(started.url);
        if (!popup) {
          record("canvas_popup_blocked");
          setError(t("請允許彈出視窗後再付款。", "Allow pop-ups, then try payment again."));
          return;
        }
        record("canvas_checkout_opened");
        const status = await waitForCheckoutPopup(popup);
        if (status === "cancel") {
          record("canvas_checkout_cancelled");
          return;
        }
        closed = status === "closed";
        if (closed) record("canvas_checkout_closed");
      }
      // A successful checkout may precede the wallet update. Never invite a second charge.
      if (!closed) phase.current = "pending";
      const snap = closed || !previous.ok ? await getCreditSnapshotAction() : await waitForGrant(previous.creditUsd);
      if (snap.ok && previous.ok && creditGrantLanded(previous, snap)) {
        phase.current = "done";
        record("canvas_credit_received");
        notifyCreditsChanged(snap);
        onPaid(snap.creditUsd);
      }
    } catch {
      if (phase.current === "checkout") {
        record("canvas_checkout_failed");
        setError(t("無法完成付款，請稍後再試。", "Checkout failed. Please try again later."));
      }
    } finally {
      if (phase.current === "pending") {
        record("canvas_payment_pending");
        setPending(true);
        setError(t("付款尚未入帳，請稍後查看餘額。", "Payment is pending. Check your balance later."));
      }
      if (phase.current === "checkout") phase.current = "idle";
      setWaiting(false);
    }
  }

  if (exit === "claiming") return null;
  if (exit) return <CanvasTopupExitSurvey attemptId={exit.attemptId} isZh={isZh} onClose={onClose} />;

  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={(event) => {
        event.preventDefault();
        void dismiss();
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
        <fieldset disabled={waiting || pending} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
          <button type="button" onClick={() => void dismiss()} disabled={waiting} className="min-h-11 px-2 disabled:opacity-60">
            {pending ? t("關閉", "Close") : t("取消", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={waiting || pending}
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
