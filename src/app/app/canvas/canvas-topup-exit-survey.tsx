"use client";

import { useId, useRef } from "react";
import { SURVEY_REASONS } from "@/model/canvas-payment";
import { answerCanvasSurveyAction } from "@/presentation/actions/canvas-payment";

type Reason = (typeof SURVEY_REASONS)[number];
const labels: Record<Reason, [string, string]> = {
  free_only: ["我只想用免費額度", "I only want to use free credits"],
  price: ["價格太高", "It costs too much"],
  quality: ["不確定生成效果是否值得付費", "I’m not sure the results will be worth it"],
  confusing: ["我不清楚怎麼使用", "I’m not sure how to use it"],
  missing_feature: ["缺少我需要的功能", "A feature I need is missing"],
  alternative: ["我選了其他工具", "I chose another tool"],
  later: ["我打算稍後再儲值", "I’ll top up later"],
  other: ["其他原因", "Something else"],
  skip: ["略過", "Skip"],
};

export function CanvasTopupExitSurvey({ attemptId, isZh, onClose }: {
  attemptId: string;
  isZh: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const answered = useRef(false);

  function answer(reason: Reason) {
    if (answered.current) return;
    answered.current = true;
    // Never keep the canvas locked while saving optional feedback.
    onClose();
    void Promise.resolve().then(() => answerCanvasSurveyAction(attemptId, reason)).catch(() => {});
  }

  return (
    <dialog
      ref={(el) => { if (el && !el.open) el.showModal(); }}
      onCancel={(event) => { event.preventDefault(); answer("skip"); }}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto max-h-[90dvh] w-[min(92vw,440px)] overflow-auto rounded-2xl border border-white/15 bg-[#10141c] p-5 text-sm text-white backdrop:bg-black/70"
    >
      <h2 id={titleId} tabIndex={-1} autoFocus className="text-base font-semibold">
        {isZh ? "這次沒有儲值的主要原因是什麼？" : "Why did you decide not to top up?"}
      </h2>
      <p id={descriptionId} className="mt-2 text-white/75">
        {isZh ? "可自由選擇是否回答。點選一項即送出。" : "Optional. Choose one answer to send it."}
      </p>
      <div className="mt-4 grid gap-2">
        {SURVEY_REASONS.map((reason) => (
          <button
            key={reason}
            value={reason}
            type="button"
            onClick={() => answer(reason)}
            className={`min-h-11 rounded-xl px-3 py-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c6f24b] ${
              reason === "skip" ? "justify-self-end text-white/75" : "border border-white/15 text-left"
            }`}
          >
            {labels[reason][isZh ? 0 : 1]}
          </button>
        ))}
      </div>
    </dialog>
  );
}
