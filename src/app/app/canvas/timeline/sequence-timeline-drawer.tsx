"use client";

// Bottom drawer for one `ffmpeg:sequence` node. Wires register sources, while timeline
// instances own their trims and can be removed independently. Run uses one FFmpeg job.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Loader2, Minus, Pause, Play, Plus, Rows3, Type, X, Scissors, Trash2, Undo2, Redo2, StepBack, StepForward, Maximize2 } from "lucide-react";
import { resolveNodeInputs } from "@/service/canvas/core/graph";
import { SequenceTranscriptPanel } from "./sequence-transcript-panel";
import { SequenceBrollPanel } from "./sequence-broll-panel";
import { SequenceSourcePanel } from "./sequence-source-panel";
import { removeSequenceItem, splitSequenceClip, stepSequenceFrame } from "./sequence-instance-edits";
import type { CanvasSequence } from "@/model/canvas-sequence";
import {
  placeClips,
  readSequence,
  sameSequence,
  sequenceIssues,
  sequenceLengthKnown,
  sequenceTotalSec,
  syncSequenceWithEdges,
} from "@/service/canvas/core/sequence";
import { CanvasTextSettings } from "@/app/app/canvas/nodes/canvas-text-dialog-field";
import { useCanvasNodeActions } from "@/app/app/canvas/nodes/port-colors";
import { BeatSyncButton } from "@/app/app/canvas/timeline/beat-sync-button";
import { SequenceInspector } from "@/app/app/canvas/timeline/sequence-inspector";
import { SAFE_AREAS, SequencePreview } from "@/app/app/canvas/timeline/sequence-preview";
import { SequenceTracks } from "@/app/app/canvas/timeline/sequence-tracks";
import {
  addTextLayer,
  fitZoomIndex,
  formatSec,
  type SequenceSelection,
} from "@/app/app/canvas/timeline/sequence-timeline-model";
import { useSequenceSources } from "@/app/app/canvas/timeline/use-sequence-sources";

const ZOOMS = [8, 15, 25, 40, 60, 90];

import { SequenceEffectsPanel } from './sequence-effects-panel';
import { SequenceAiPanel } from './sequence-ai-panel';

import { SequenceLayoutPanel } from './sequence-layout-panel';

type DrawerProps = {
  initialLayout?: boolean;
  canvasId: string;
  planEdit: typeof import('@/presentation/actions/sequence-ai').planSequenceEdit;
  nodeId: string;
  onClose: () => void;
  onCopyFormat?: (id: string, aspect: CanvasSequence['aspectRatio']) => void;
};

export function SequenceTimelineDrawer(props: DrawerProps) {
  // Keyed editor state keeps histories and playback scoped to the selected Sequence.
  return <SequenceTimelineEditor key={props.nodeId} {...props} />;
}

function SequenceTimelineEditor({ initialLayout, canvasId, planEdit, nodeId, onClose, onCopyFormat }: DrawerProps) {
  const [region, setRegion] = useState<[number, number]>();
  const [preview, setPreview] = useState<{ base: string; seq: CanvasSequence }>();
  const [safeArea, setSafeArea] = useState('');
  const { nodes, edges, catalog, locale, isFlowRunning, onUpdateNodeData, onRunNode, onGenerateBrollCandidates } = useCanvasNodeActions();
  const isZh = locale === "zh-Hant" || locale === "zh-Hans";
  const t = (zh: string, en: string) => (isZh ? zh : en);
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<"layout" | "inspector" | "sources" | "transcript" | "broll" | "effects" | "ai">(initialLayout ? "layout" : "inspector");
  const [history, setHistory] = useState<{ past: CanvasSequence[]; future: CanvasSequence[] }>({ past: [], future: [] });
  const node = nodes.find((n) => n.id === nodeId);
  const toolParams = node?.data.toolParams;

  const stored = useMemo(() => readSequence(toolParams), [toolParams]);
  const seq = useMemo(() => syncSequenceWithEdges(stored, nodeId, edges), [stored, nodeId, edges]);
  const sources = useSequenceSources({ nodeId, nodes, edges, catalog, locale, isZh });
  const durations = useMemo(
    () => Object.fromEntries(Object.entries(sources).map(([ref, s]) => [ref, s.durationSec])),
    [sources],
  );
  // Draft playback never feeds the edge-sync autosave or undo history.
  const captions = useMemo(() => resolveNodeInputs(nodeId, nodes, edges, catalog).inputs, [nodeId, nodes, edges, catalog]);
  const captionsText = seq.captionOverride ?? captions.prompt ?? node?.data.prompt ?? '';
  const base = useMemo(() => panel === 'ai' ? JSON.stringify([seq, sources, captionsText]) : '', [panel, seq, sources, captionsText]);
  const draft = preview?.base === base ? preview.seq : undefined;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const running = node?.data.status === "queued" || node?.data.status === "running";
  const editable = (panel === 'layout' || panel === 'inspector') && !draft && !playing && !running && !isFlowRunning;
  const [placement, setPlacement] = useState<{base: CanvasSequence; next: CanvasSequence; time: number}>();
  if (placement && (!editable || placement.base !== seq || placement.time !== time)) setPlacement(undefined);
  const view = draft ?? placement?.next ?? seq;
  const placed = useMemo(() => placeClips(view, durations), [view, durations]);
  const totalSec = useMemo(() => sequenceTotalSec(view, durations), [view, durations]);
  const originalSec = draft ? sequenceTotalSec(seq, durations) : totalSec;
  const range: [number, number] = region && region[1] <= originalSec ? region : [0, originalSec];
  const lengthKnown = sequenceLengthKnown(seq, durations);
  const issues = useMemo(() => sequenceIssues(seq, durations), [seq, durations]);

  const [selection, setSelection] = useState<SequenceSelection>(null);
  // null = fit the whole timeline into the track pane until the user zooms.
  const [userZoom, setUserZoom] = useState<number | null>(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setPaneWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const zoom = userZoom ?? fitZoomIndex(ZOOMS, paneWidth, totalSec, 80);
  const setZoom = (update: (z: number) => number) => setUserZoom(update(zoom));

  const write = useCallback(
    (next: CanvasSequence) => onUpdateNodeData(nodeId, { toolParams: { ...(toolParams ?? {}), sequence: next } }),
    [nodeId, onUpdateNodeData, toolParams],
  );
  const save = useCallback((next: CanvasSequence) => {
    if (sameSequence(seq, next)) return;
    setHistory((prev) => ({ past: [...prev.past.slice(-99), seq], future: [] }));
    write(next);
  }, [seq, write]);
  const restore = (direction: "undo" | "redo") => {
    const list = direction === "undo" ? history.past : history.future;
    const next = list.at(-1);
    if (!next) return;
    setHistory(direction === "undo"
      ? { past: history.past.slice(0, -1), future: [...history.future, seq] }
      : { past: [...history.past, seq], future: history.future.slice(0, -1) });
    write(next);
    setSelection(null);
  };
  // New or removed wires are written into the stored document while the drawer is open.
  useEffect(() => {
    if (node && !sameSequence(stored, seq)) write(seq);
  }, [node, write, seq, stored]);

  const onStop = useCallback(() => setPlaying(false), []);
  const onSeek = useCallback((sec: number) => {
    setPlaying(false);
    setTime(sec);
  }, []);

  if (!node) return null;

  const showDraft = (next?: CanvasSequence) => {
    setPreview(next ? { base, seq: next } : undefined);
    setSelection(null);
    onSeek(0);
  };
  const captionsWired = edges.some((e) => e.target === nodeId && e.targetHandle === "prompt");


  const removeSelected = () => {
    save(removeSequenceItem(seq, selection));
    setSelection(null);
  };

  return (
    <div
      className={`nodrag nowheel absolute inset-x-0 bottom-0 z-40 flex ${expanded ? "h-[min(780px,90%)]" : "h-[440px]"} flex-col border-t border-white/10 bg-[#0e121a]/97 shadow-[0_-12px_40px_rgba(0,0,0,0.5)] backdrop-blur-md`}
      tabIndex={0}
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]")) return;
        if (draft && !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
          event.preventDefault();
          restore(event.shiftKey ? "redo" : "undo");
        } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onSeek(stepSequenceFrame(time, event.key === "ArrowLeft" ? -1 : 1, seq.fps, totalSec));
        } else if (event.key === "Delete" || event.key === "Backspace") {
          event.preventDefault();
          removeSelected();
        } else if (event.key.toLowerCase() === "s" && !event.metaKey && !event.ctrlKey) {
          const clip = selection?.kind === "clip" ? selection.id : placed.find((item) => time >= item.start && time < item.end)?.clip.id;
          if (clip) save(splitSequenceClip(seq, clip, time, durations));
        }
      }}
      data-testid="sequence-timeline"
    >
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-white/8 px-3">
        <Rows3 className="h-4 w-4 text-[#c6f24b]" />
        <span className="text-[12px] font-bold text-white">{t("時間線", "Timeline")}</span>
        <span className="text-[11px] text-white/45">
          {seq.tracks.video.length} {t("段片段", "clips")} · {lengthKnown ? formatSec(totalSec) : t("長度未知", "length unknown")} ·{" "}
          {seq.aspectRatio} {seq.resolution === "4k" ? "4K" : seq.resolution}
        </span>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          disabled={placed.length === 0}
          className="ml-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"
          aria-label={playing ? t("暫停", "Pause") : t("播放", "Play")}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <span className="w-[86px] font-mono text-[11px] text-white/70">
          {formatSec(time)} / {formatSec(totalSec)}
        </span>
        <div className="contents" inert={!!draft}>
        <button
          type="button"
          onClick={() => {
            const { seq: next, id } = addTextLayer(seq, time, t("標題", "Title"), totalSec);
            save(next);
            setSelection({ kind: "layer", id });
          }}
          className="flex cursor-pointer items-center gap-1 rounded-[8px] border border-white/12 bg-white/6 px-2 py-1 text-[11px] text-white/85 hover:bg-white/12"
        >
          <Type className="h-3 w-3" />
          {t("加文字", "Add text")}
        </button>
        <BeatSyncButton seq={seq} sources={sources} durations={durations} isZh={isZh} onChange={save} />
        </div>
        <div className="flex items-center gap-0.5 rounded-[8px] border border-white/10 px-1">
          <button type="button" aria-label={t("縮小", "Zoom out")} onClick={() => setZoom((z) => Math.max(0, z - 1))} className="cursor-pointer p-1 text-white/70 hover:text-white">
            <Minus className="h-3 w-3" />
          </button>
          <button type="button" aria-label={t("放大", "Zoom in")} onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} className="cursor-pointer p-1 text-white/70 hover:text-white">
            <Plus className="h-3 w-3" />
          </button>
        </div>
        {issues.length ? (
          <span className="flex items-center gap-1 truncate text-[11px] text-amber-300" title={issues.map((i) => i.message).join("\n")}>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {issues.length} {t("個問題", "issue(s)")}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={!!draft || running || isFlowRunning || placed.length === 0}
            onClick={() => {
              const format = `${node.data.label || 'Sequence'} · ${seq.aspectRatio} · ${seq.resolution}`;
              if (window.confirm(t(`確認輸出 ${format}？將執行一次 Run，可能扣除點數。`, `Render ${format}? This runs one job and may use credits.`))) onRunNode(nodeId);
            }}
            className="flex cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#c6f24b] px-3 py-1.5 text-[11px] font-bold text-[#11141b] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? t("輸出中…", "Rendering…") : t("輸出影片", "Render")}
          </button>
          <button type="button" onClick={onClose} aria-label={t("關閉時間線", "Close timeline")} className="cursor-pointer rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/8 px-3 py-1">
        {([
          ["layout", t("影片排版", "Video Layout")], ["inspector", t("設定", "Inspector")], ["sources", t("來源", "Sources")],
          ["transcript", t("逐字稿", "Transcript")], ["broll", "B-roll"],
          ['effects', t('效果', 'Effects')], ['ai', t('AI 剪輯', 'AI Editor')],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => { if (key !== panel) { if (preview) showDraft(); setPanel(key); } }} className={`cursor-pointer rounded px-2 py-1 text-xs ${panel === key ? "bg-white/15 text-white" : "text-white/50 hover:text-white"}`}>{label}</button>
        ))}
        <div className="mx-2 h-4 border-l border-white/15" />
        {([
          [t("還原", "Undo"), Undo2, () => restore("undo"), history.past.length === 0],
          [t("重做", "Redo"), Redo2, () => restore("redo"), history.future.length === 0],
          [t("前一格", "Previous frame"), StepBack, () => onSeek(stepSequenceFrame(time, -1, seq.fps, totalSec)), false],
          [t("下一格", "Next frame"), StepForward, () => onSeek(stepSequenceFrame(time, 1, seq.fps, totalSec)), false],
          [t("切開", "Split"), Scissors, () => {
            const clip = selection?.kind === "clip" ? selection.id : placed.find((item) => time >= item.start && time < item.end)?.clip.id;
            if (clip) save(splitSequenceClip(seq, clip, time, durations));
          }, placed.length === 0],
          [t("刪除補位", "Ripple delete"), Trash2, removeSelected, selection === null],
          [expanded ? t("縮小介面", "Collapse editor") : t("放大介面", "Expand editor"), Maximize2, () => setExpanded((value) => !value), false],
        ] as const).map(([label, Icon, action, disabled]) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={action} disabled={disabled || (!!draft && Icon !== StepBack && Icon !== StepForward && Icon !== Maximize2)}
            className="cursor-pointer rounded p-1.5 text-white/70 hover:bg-white/10 disabled:opacity-30"><Icon className="h-3.5 w-3.5" /></button>
        ))}
        <label className="ml-2 flex shrink-0 items-center gap-1 text-[11px] text-white/65" title={t('概略範圍，僅供預覽', 'Approximate guides, preview only')}>
          {t('安全區', 'Safe area')}
          <select aria-label={t('安全區', 'Safe area')} value={safeArea} onChange={e => setSafeArea(e.target.value)} className="rounded bg-[#212631] p-1 text-white">
            <option value="">{t('關閉', 'Off')}</option>
            {Object.keys(SAFE_AREAS).map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        {onCopyFormat && <div className="ml-2 flex shrink-0 items-center gap-1 text-[11px] text-white/65">
          {t('建立獨立節點', 'Copy to new node')}
          {[seq, ...(seq.versions ?? [])].map(edit => (
            <button key={edit.aspectRatio} type="button" disabled={isFlowRunning}
              onClick={() => onCopyFormat(nodeId, edit.aspectRatio)}
              className="cursor-pointer rounded border border-white/15 px-2 py-1 text-white hover:bg-white/10 disabled:opacity-40">
              + {edit.aspectRatio}
            </button>
          ))}
        </div>}
      </div>
      {/* Body: preview · tracks · inspector */}
      <div className="flex min-h-0 flex-1">
        <div className={`${panel === "layout" ? "w-[32%]" : "w-[170px]"} shrink-0 border-r border-white/8`}>
          <SequencePreview
            editor={editable ? {seq, selection, onSelect:setSelection, save,
              preview: next => setPlacement(next ? {base:seq,next,time} : undefined)} : undefined}
            safeArea={safeArea}
            seq={view}
            captionsText={view.captionOverride ?? captionsText}
            captionTimings={captions.captionTimings}
            placed={placed}
            sources={sources}
            totalSec={totalSec}
            time={time}
            playing={playing}
            onTime={setTime}
            onStop={onStop}
          />
        </div>
        <div ref={paneRef} className="min-w-0 flex-1 overflow-auto" onPointerDown={() => setSelection(null)}>
          {placed.length === 0 ? (
            <div className="flex h-full items-center justify-center text-[12px] text-white/45">
              {t("把影片連到這個節點的「片段」輸入，就會出現在時間線上", "Wire videos into this node's Clips input to place them here")}
            </div>
          ) : (
            <SequenceTracks
              readOnly={!!draft}
              region={panel === 'ai' && !draft ? range : undefined}
              onRegion={panel === 'ai' && !draft ? setRegion : undefined}
              seq={view}
              placed={placed}
              totalSec={totalSec}
              sources={sources}
              pps={ZOOMS[zoom]!}
              time={time}
              selection={selection}
              isZh={isZh}
              onSelect={setSelection}
              onSeek={onSeek}
              onChange={save}
            />
          )}
        </div>
        <div className="w-[250px] shrink-0 overflow-y-auto border-l border-white/8 p-3">
          {panel === 'effects' && <SequenceEffectsPanel seq={seq} time={time} totalSec={totalSec} isZh={isZh} onChange={save} />}
          {panel === 'ai' && <SequenceAiPanel canvasId={canvasId} nodeId={nodeId} planEdit={planEdit} base={base}
            seq={seq} captionsText={captionsText} sources={sources} totalSec={originalSec} region={range} onRegion={setRegion}
            disabled={running || isFlowRunning || !lengthKnown || !originalSec || !!issues.length} isZh={isZh}
            previewing={!!draft} onPreview={showDraft} onApply={next => { showDraft(); setRegion(undefined); save(next); }} />}
          {panel === "sources" && <SequenceSourcePanel seq={seq} sources={sources} isZh={isZh} onChange={save} />}
          {panel === "transcript" && <SequenceTranscriptPanel seq={seq} durations={durations} captionsText={captionsText} isZh={isZh} onSeek={onSeek} onChange={save} />}
          {panel === "broll" && <SequenceBrollPanel seq={seq} sources={sources} time={time} totalSec={totalSec} isZh={isZh} onChange={save} onGenerateCandidates={onGenerateBrollCandidates ? (request) => onGenerateBrollCandidates(nodeId, request) : undefined} />}
          {panel === 'layout' && <fieldset disabled={running || isFlowRunning}><SequenceLayoutPanel seq={view} selection={selection} onSelect={setSelection} sources={sources} isZh={isZh} onChange={save}/></fieldset>}
          {panel === "inspector" && <CanvasTextSettings nodeId={nodeId} nodes={nodes} edges={edges} isZh={isZh}>
          <SequenceInspector
            totalSec={totalSec}
            time={time}
            onSeek={onSeek}
            seq={view}
            selection={selection}
            sources={sources}
            isZh={isZh}
            captionsText={captionsText}
            captionsWired={captionsWired}
            onChange={save}
            onCaptionsText={(captionOverride) => save({ ...seq, captionOverride })}
            onRemove={removeSelected}
          />
          </CanvasTextSettings>}
        </div>
      </div>
    </div>
  );
}
