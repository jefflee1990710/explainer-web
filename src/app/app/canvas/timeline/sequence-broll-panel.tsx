"use client";

// A non-destructive B-roll picker using the workspace's standard image-generation jobs.
import { useRef, useState } from "react";
import { LockKeyhole, Sparkles } from "lucide-react";
import type { CanvasSequence } from "@/model/canvas-sequence";
import { NumField, SelectField, TextAreaField } from "./sequence-fields";
import { applyBroll, requestBrollCandidates, type BrollGenerationHandler } from "./sequence-broll-model";
import { SequenceBrollCandidates } from "./sequence-broll-candidates";
import type { SequenceSource } from "./use-sequence-sources";

export type SequenceBrollPanelProps = {
  seq: CanvasSequence;
  sources: Record<string, SequenceSource>;
  time: number;
  totalSec: number;
  isZh: boolean;
  onChange: (next: CanvasSequence) => void;
  // The timeline drawer supplies the workspace job callback; outputs arrive through sources.
  onGenerateCandidates?: BrollGenerationHandler;
};

export function SequenceBrollPanel({ seq, sources, time, totalSec, isZh, onChange, onGenerateCandidates }: SequenceBrollPanelProps) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  const [startSec, setStartSec] = useState(() => Math.max(0, Math.min(time, totalSec)));
  const [endSec, setEndSec] = useState(() => Math.min(totalSec, Math.max(0, time) + 3));
  const [replaceId, setReplaceId] = useState("");
  const [candidateRefs, setCandidateRefs] = useState<[string, string]>(["", ""]);
  const [prompt, setPrompt] = useState("");
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generationLock = useRef(false);
  const brolls = seq.tracks.overlay.filter((layer) => layer.id.startsWith("broll-"));
  const existing = brolls.find((layer) => layer.id === replaceId);
  const start = existing?.startSec ?? startSec;
  const end = existing?.endSec ?? endSec;
  const validWindow = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end <= totalSec;
  const available = Object.entries(sources).filter(([, source]) => source.kind !== "audio" && source.url);
  const buttonClass = "cursor-pointer rounded-[8px] border border-white/10 px-2 py-1.5 text-[11px] text-white/85 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40";

  const apply = (ref: string) => {
    try {
      const next = applyBroll(seq, sources, ref, start, end, totalSec, replaceId || undefined);
      onChange(next);
      // Switching candidates replaces the just-applied window instead of stacking duplicates.
      setReplaceId(next.tracks.overlay.find((layer) => !seq.tracks.overlay.some((old) => old.id === layer.id))?.id ?? replaceId);
      setError("");
      setNotice(t("已套用 B-roll，音軌及鏡長已保留。", "B-roll applied. Audio and shot timing preserved."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("套用失敗", "Could not apply B-roll"));
    }
  };

  const generate = async () => {
    if (!onGenerateCandidates || generationLock.current) return;
    generationLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const refs = await requestBrollCandidates({ prompt, startSec: start, endSec: end, aspectRatio: seq.aspectRatio, paidGenerationAuthorized: confirmPaid }, onGenerateCandidates);
      if (refs?.length === 2) setCandidateRefs([refs[0]!, refs[1]!]);
      setConfirmPaid(false);
      setNotice(t("候選要求已提交。素材完成並連接後，可在下方比較及套用。", "Candidates requested. Compare and apply them below once their outputs are ready and connected."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("候選生成失敗", "Could not request candidates"));
    } finally {
      generationLock.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-label={t("B-roll 編輯", "B-roll editor")} className="flex flex-col gap-3 text-white/85">
      <div className="flex items-center gap-1.5 text-[11px] text-[#c6f24b]">
        <LockKeyhole className="h-3 w-3" aria-hidden="true" />
        {t("音軌及鏡長鎖定", "Audio and shot timing locked")}
      </div>
      <SelectField label={t("編輯範圍", "Edit target")} value={replaceId} options={[
        { value: "", label: t("新增 B-roll", "Add B-roll") },
        ...brolls.map((layer) => ({ value: layer.id, label: `${layer.startSec.toFixed(1)}–${(layer.endSec ?? totalSec).toFixed(1)}s · ${layer.ref ? sources[layer.ref]?.label ?? "B-roll" : "B-roll"}` })),
      ]} onChange={(id) => { setReplaceId(id); setConfirmPaid(false); setError(""); }} />
      {existing ? (
        <p className="text-[11px] text-white/55">{t("替換保留原範圍", "Replacement keeps the original window")} · {start.toFixed(1)}–{end.toFixed(1)}s</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumField label={t("開始 (秒)", "Start (s)")} value={startSec} min={0} max={totalSec} onChange={(value) => { setStartSec(value ?? 0); setConfirmPaid(false); }} />
            <NumField label={t("結束 (秒)", "End (s)")} value={endSec} min={0} max={totalSec} onChange={(value) => { setEndSec(value ?? 0); setConfirmPaid(false); }} />
          </div>
          <button type="button" className={buttonClass} onClick={() => { setStartSec(Math.max(0, Math.min(time, totalSec))); setEndSec(Math.min(totalSec, Math.max(0, time) + 3)); setConfirmPaid(false); }}>
            {t("使用播放頭起點", "Start at playhead")}
          </button>
        </>
      )}
      {!validWindow ? <p className="text-[11px] text-amber-300">{t("請設定時間線內有效的開始及結束時間。", "Choose a valid start and end within the timeline.")}</p> : null}
      <SequenceBrollCandidates sources={available} refs={candidateRefs} isZh={isZh} durationSec={end - start} disabled={!validWindow || Boolean(replaceId && !existing)} onSelect={(index, ref) => setCandidateRefs((previous) => index === 0 ? [ref, previous[1]] : [previous[0], ref])} onApply={apply} />
      {available.length === 0 ? <p className="text-[11px] text-white/50">{t("連接圖片或影片即可作 B-roll。", "Connect an image or video to use it as B-roll.")}</p> : null}
      <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
        <TextAreaField label={t("建立兩個 AI 候選", "Create two AI candidates")} value={prompt} onChange={(value) => { setPrompt(value); setConfirmPaid(false); }} placeholder={t("描述 B-roll 畫面及兩個方向", "Describe the B-roll and two variations")} rows={2} />
        <label className="flex items-start gap-1.5 text-[10px] leading-relaxed text-white/60">
          <input type="checkbox" className="mt-0.5 accent-[#c6f24b]" checked={confirmPaid} disabled={busy || !onGenerateCandidates} onChange={(event) => setConfirmPaid(event.target.checked)} />
          {t("我同意按圖片模型費率付費生成兩個候選，按下確認後立即提交生成。", "I authorize two paid image candidates at the image model's rate. Confirming submits both generations immediately.")}
        </label>
        <button type="button" className={`${buttonClass} flex items-center justify-center gap-1 text-[#c6f24b]`} disabled={busy || !validWindow || !confirmPaid || !prompt.trim() || !onGenerateCandidates} onClick={() => void generate()}>
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          {busy ? t("提交中…", "Requesting…") : t("確認並建立兩個候選", "Confirm and create two candidates")}
        </button>
        {!onGenerateCandidates ? <p className="text-[10px] text-white/45">{t("AI 候選需連接工作區 Agent 生成流程。", "AI candidates require the workspace agent generation flow.")}</p> : null}
      </div>
      {error ? <p role="alert" className="text-[11px] text-red-300">{error}</p> : null}
      {notice ? <p role="status" className="text-[11px] text-[#c6f24b]">{notice}</p> : null}
    </section>
  );
}
