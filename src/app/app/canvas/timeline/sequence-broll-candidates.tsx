"use client";

// Two independently selectable previews let users compare before committing a replacement.
import { SelectField } from "./sequence-fields";
import type { SequenceSource } from "./use-sequence-sources";

export function SequenceBrollCandidates({ sources, refs, isZh, durationSec, disabled, onSelect, onApply }: {
  sources: [string, SequenceSource][];
  refs: [string, string];
  isZh: boolean;
  durationSec: number;
  disabled: boolean;
  onSelect: (index: number, ref: string) => void;
  onApply: (ref: string) => void;
}) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  return (
    <div className="grid grid-cols-2 gap-2">
      {refs.map((ref, index) => {
        const source = sources.find(([id]) => id === ref)?.[1];
        const tooShort = source?.kind === "video" && (source.durationSec === undefined || source.durationSec < durationSec);
        return (
          <div key={index} className="flex min-w-0 flex-col gap-2">
            <SelectField label={`${t("候選", "Candidate")} ${index + 1}`} value={ref} options={[
              { value: "", label: t("選擇現有素材", "Choose existing media") },
              ...sources.map(([id, item]) => ({ value: id, label: item.label })),
            ]} onChange={(value) => onSelect(index, value)} />
            {source?.url ? (
              source.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- user-provided canvas media
                <img src={source.previewUrl ?? source.url} alt={source.label} className="aspect-video w-full rounded-md bg-black object-cover" />
              ) : (
                <video key={ref} src={source.previewUrl ?? source.url} controls muted playsInline preload="metadata" aria-label={source.label} className="aspect-video w-full rounded-md bg-black object-cover" />
              )
            ) : null}
            {tooShort ? <p className="text-[10px] text-amber-300">{t("長度不足或仍在讀取", "Too short or duration loading")}</p> : null}
            <button type="button" disabled={disabled || !source || tooShort} onClick={() => onApply(ref)} className="cursor-pointer rounded-[8px] border border-[#c6f24b]/30 px-2 py-1 text-[11px] text-[#c6f24b] hover:bg-[#c6f24b]/10 disabled:cursor-not-allowed disabled:opacity-40">
              {t("套用候選", "Apply candidate")} {index + 1}
            </button>
          </div>
        );
      })}
    </div>
  );
}
