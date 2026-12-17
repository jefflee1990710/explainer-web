"use client";

import { useRef, useState } from "react";
import { VideoComparisonControls } from "./video-comparison-controls";
import { X } from "lucide-react";
import { DialogBackdrop } from "@/presentation/components/dialog-backdrop";
import { formatUsd } from "@/service/billing/usd";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { TextModelPicker } from "./nodes/text-model-picker";
import { analyzerModels, createAnalyzer, selectOutput, type CompareAddition, type CompareItem } from "./canvas-compare";

export function CanvasCompareDialog({ items, models, isZh, onAdd, onClose }: {
  items: CompareItem[];
  models: readonly CanvasModelSpec[];
  isZh: boolean;
  onAdd: (addition: CompareAddition) => void;
  onClose: () => void;
}) {
  const left = useRef<HTMLVideoElement>(null);
  const right = useRef<HTMLVideoElement>(null);
  const videoPair = items.length === 2 && items.every(item => item.kind === 'video');
  const [scope, setScope] = useState("");
  const [modelId, setModelId] = useState("");
  const inputs = scope ? items.filter(item => item.node.id === scope) : items;
  const choices = analyzerModels(inputs, models);
  const spec = choices.find(model => model.id === modelId) ?? choices[0];
  function add(addition: CompareAddition | null) {
    if (!addition) return;
    onAdd(addition);
    onClose();
  }

  return <DialogBackdrop className="grid place-items-center bg-black/70 p-3 backdrop-blur-sm" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-labelledby="compare-title" data-canvas-multi-select-menu
      className="max-h-[92dvh] w-[min(72rem,94vw)] overflow-auto rounded-2xl border border-white/15 bg-[#10141c] text-white shadow-2xl"
      onClick={event => event.stopPropagation()} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}>
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 id="compare-title" className="text-base font-semibold">{isZh ? "比較與選取" : "Compare / Select"} · {items.length}</h2>
        <button autoFocus type="button" aria-label={isZh ? "關閉" : "Close"} onClick={onClose} className="rounded-lg border border-white/15 p-1.5 hover:bg-white/10"><X size={16} /></button>
      </header>
      <div className="flex gap-3 overflow-x-auto p-4">
        {items.map((item, index) => <article key={item.node.id} className={`${videoPair ? 'min-w-0' : 'min-w-[min(19rem,75vw)]'} flex-1 rounded-xl border border-white/10 bg-white/5 p-3`}>
          <h3 className="truncate text-sm font-semibold" title={item.title}>{index + 1}. {item.title}</h3>
          <div className="my-3 grid h-[clamp(10rem,38vh,28rem)] grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-lg bg-black/60">
            {item.kind === "video" ? <video ref={videoPair ? (index === 0 ? left : right) : undefined} controls playsInline preload="metadata" className="h-full w-full object-contain" src={item.url} />
              : item.kind === "audio" ? <audio controls preload="metadata" className="w-full" src={item.url} />
              // eslint-disable-next-line @next/next/no-img-element -- Canvas media URLs are dynamic.
              : <img loading="lazy" className="h-full w-full object-contain" src={item.url} alt={item.title} />}
          </div>
          <p className="mb-3 text-xs text-white/65">{item.costUsd == null ? (isZh ? "無費用紀錄" : "No cost recorded")
            : `${item.estimated ? (isZh ? "預估" : "Estimate") : (isZh ? "上次費用" : "Last cost")} ${formatUsd(item.costUsd)}`}</p>
          <button type="button" className="w-full rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-bold text-[#11141b] hover:brightness-110"
            onClick={() => add(selectOutput(items, item, isZh))}>{isZh ? "選為新媒體節點" : "Select as new media node"}</button>
        </article>)}
      </div>
      {videoPair && <VideoComparisonControls key={JSON.stringify(items.map(item => [item.node.id, item.url]))}
        left={left} right={right} isZh={isZh} />}
      <footer className="grid gap-3 border-t border-white/10 p-4 text-xs sm:grid-cols-[1fr_1fr_auto] sm:items-start">
        <label className="flex min-w-0 flex-col gap-1 text-[10px] text-white/50">{isZh ? "分析範圍" : "Analyze"}
          <select value={scope} onChange={event => setScope(event.target.value)} className="rounded-lg border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90">
            <option value="">{isZh ? "比較全部" : "Compare all"}</option>
            {items.map((item, index) => <option key={item.node.id} value={item.node.id}>{index + 1}. {item.title}</option>)}
          </select>
        </label>
        {spec ? <TextModelPicker spec={spec} choices={choices} isZh={isZh} locale={isZh ? "zh-Hant" : "en"} disabled={false} onChange={setModelId} />
          : <p role="status" className="text-amber-200">{isZh ? "沒有相容的模型，請改選單一素材或調整選取範圍。" : "No compatible model. Try one item or change the selection."}</p>}
        <button type="button" disabled={!spec} onClick={() => add(createAnalyzer(items, inputs, spec, models, isZh))}
          className="rounded-lg border border-white/15 px-3 py-2 font-semibold hover:bg-white/10 disabled:opacity-40 sm:mt-3">{isZh ? "建立分析節點" : "Add analyzer"}</button>
        <p className="text-white/60 sm:col-span-3">{isZh ? "建立節點不收費。執行分析時才依 token 用量計費。" : "Adding a node is free. Analysis is billed by token when you run it."}</p>
      </footer>
    </div>
  </DialogBackdrop>;
}
