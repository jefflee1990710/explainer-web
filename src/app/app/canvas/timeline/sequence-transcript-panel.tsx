"use client";

// Sequence-local transcript edits flow through the drawer's shared undo history.
import { Play, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CanvasSequence } from "@/model/canvas-sequence";
import type { SequenceDurations } from "@/service/canvas/core/sequence/timeline";
import { SequenceCaptionStylePicker } from "./sequence-caption-style-picker";
import { formatSec } from "./sequence-timeline-model";
import { generateTranscriptCut, deleteTranscriptCue, editTranscriptCue, transcriptCues, type TranscriptCutError } from "./sequence-transcript-model";

const CUT_ERRORS: Record<TranscriptCutError, [string, string]> = {
  budget: ['所選時長不足以容納一句字幕。', 'Choose a duration long enough for a complete sentence.'],
  motion: ['剪接會中斷關鍵影格動畫，請先調整覆疊範圍。', 'Adjust the animated overlay before cutting across it.'],
  timing: ["請先取得所有影片長度，字幕時間須位於時間線內。", "Load all video durations and keep cue times inside the timeline."],
  transition: ["含重疊轉場的時間線暫不支援逐句剪接。請先改用硬切。", "Sentence cuts require a timeline with cut transitions."],
  captions: ["字幕時間重疊或順序有誤，請先修正 SRT。", "Fix overlapping or unordered SRT cues before cutting."],
  "last-video": ["無法刪除時間線的全部影片。", "Keep at least one video segment."],
  "video-overlay": ["此句跨越影片覆疊，覆疊來源入點目前無法同步裁切。", "This cut crosses a video overlay whose source offset cannot be trimmed."],
  audio: ["此句跨越循環、淡入淡出或未知長度音訊，請先調整音訊。", "Adjust intersecting looped, faded, or unknown-duration audio before cutting."],
  limits: ["剪接後超出影片或音訊片段數量上限。", "The cut would exceed the video or audio item limit."],
};

export function SequenceTranscriptPanel({ seq, durations, captionsText, time, isZh, onSeek, onChange }: {
  time: number;
  seq: CanvasSequence;
  durations: SequenceDurations;
  captionsText: string;
  isZh: boolean;
  onSeek: (sec: number) => void;
  onChange: (next: CanvasSequence) => void;
}) {
  const [error, setError] = useState<TranscriptCutError | null>(null);
  const [budget, setBudget] = useState(30);
  const cues = transcriptCues(seq, captionsText);
  const t = (zh: string, en: string) => isZh ? zh : en;
  return (
    <section aria-label={t("逐句剪接", "Transcript editing")} className="space-y-2 text-[11px]">
      <p className="text-white/50">{t("刪句會剪走該句時間範圍並前移後續內容。改字只會更新字幕。", "Deleting a sentence removes its time range and ripples later content. Text edits update captions.")}</p>
      {cues.length > 0 && <SequenceCaptionStylePicker seq={seq} isZh={isZh} onChange={(next) => {
        onChange(next);
        // Jump to the first cue so the new style is visible in the preview.
        if (!cues.some((cue) => time >= cue.start && time < cue.end)) onSeek(cues[0]!.start);
      }} />}
      {cues.length > 0 && <div className="space-y-2 rounded-[8px] border border-white/10 p-2 text-white/70">
        <label className="flex items-center justify-between">{t('時長上限', 'Duration limit')}
          <select className="rounded bg-[#12161f] px-2 py-1" value={budget} onChange={event => setBudget(Number(event.target.value))}>
            {[5, 15, 30, 60, 90, 120, 180, 600].map(value => <option key={value} value={value}>{value}s</option>)}
          </select>
        </label>
        <p>{t('粗剪依序保留整句，精華優先選問句、數字與關鍵詞。兩者都會移除空隙並更新目前版本。', 'Rough cut keeps sentences in order. Highlights favor questions, numbers and keywords. Both remove gaps and update this version.')}</p>
        <div className="flex gap-2">{(['rough', 'highlight'] as const).map(mode => <button key={mode} type="button" className="flex-1 rounded bg-white/10 p-1 text-[#c6f24b]" onClick={() => {
          const result = generateTranscriptCut(seq, durations, cues, mode, budget);
          if ('error' in result) return setError(result.error);
          setError(null);
          onSeek(0);
          onChange(result.seq);
        }}>{mode === 'rough' ? t('粗剪', 'Rough cut') : t('精華', 'Highlights')}</button>)}</div>
      </div>}
      {error ? <p role="alert" className="rounded-[8px] border border-amber-400/30 px-2 py-1.5 text-amber-200">{t(...CUT_ERRORS[error])}</p> : null}
      {!cues.length ? <p className="text-white/40">{t("加入含時間碼的 SRT 字幕，即可逐句跳轉、改字及剪接。", "Add timed SRT captions to seek, edit text, and cut sentences.")}</p> : null}
      {cues.map((cue, index) => (
        <div key={`${index}-${cue.start}-${cue.end}`} className="rounded-[8px] border border-white/10 bg-white/[0.03] p-2">
          <div className="mb-1 flex items-center justify-between gap-2">
            <button type="button" onClick={() => onSeek(cue.start)} aria-label={`${t("跳至", "Seek to")} ${formatSec(cue.start)}`} className="flex cursor-pointer items-center gap-1 text-[#c6f24b] hover:text-white">
              <Play className="h-3 w-3" />{formatSec(cue.start)} – {formatSec(cue.end)}
            </button>
            <button type="button" aria-label={t("刪句並剪接影音", "Delete sentence and cut media")} onClick={() => {
              const result = deleteTranscriptCue(seq, durations, cues, index);
              if ("error" in result) setError(result.error);
              else { setError(null); onChange(result.seq); }
            }} className="cursor-pointer rounded p-1 text-red-300 hover:bg-red-500/10"><Trash2 className="h-3 w-3" /></button>
          </div>
          <textarea key={cue.text} aria-label={`${t("字幕", "Caption")} ${index + 1}`} defaultValue={cue.text} rows={2} onBlur={(event) => {
            const next = editTranscriptCue(seq, cues, index, event.target.value);
            if (next !== seq) onChange(next);
            else event.target.value = cue.text;
          }} className="w-full resize-y rounded border border-white/10 bg-black/20 px-2 py-1 text-white/85 outline-none focus:border-[#c6f24b]/50" />
        </div>
      ))}
    </section>
  );
}
