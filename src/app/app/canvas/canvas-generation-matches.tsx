'use client';

import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { isImageEstimation } from '@/service/canvas/core/image-estimation';
import { useState } from 'react';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import type { CanvasNode } from '@/model/canvas';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { listGenerationMatches, restoreGenerationMatch } from '@/presentation/actions/canvas-generation-history';

export type GenerationMenuContext = {
  canvasId: string;
  node?: CanvasNode;
  withAgentSave: <T>(task: (base: CanvasAgentGraph) => Promise<T>) => Promise<T>;
  acceptGraph: (base: CanvasAgentGraph, remote: CanvasAgentGraph) => unknown;
};

// Use the shared save queue before lookup and again before explicit restoration.
export function CanvasGenerationMatches({ canvasId, node, withAgentSave, acceptGraph, isZh, onClose }:
  GenerationMenuContext & { isZh: boolean; onClose: () => void }) {
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof listGenerationMatches>>>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const spec = node?.data.modelId ? findCanvasModel(node.data.modelId) : undefined;
  if (!node || node.type !== 'model' || (spec?.category !== 'image' && spec?.category !== 'video' && !isImageEstimation(spec?.id) && !motionOutputType(spec?.id ?? ''))) return null;
  const nodeId = node.id;
  async function choose(jobId?: string) {
    setBusy(true);
    setFailed(false);
    try {
      await withAgentSave(async base => {
        if (!jobId) return setMatches(await listGenerationMatches(canvasId, nodeId));
        const saved = await restoreGenerationMatch(canvasId, nodeId, jobId);
        if (!saved) throw Error('Match unavailable');
        acceptGraph(base, saved);
        onClose();
      });
    } catch {
      setFailed(true);
      setMatches(undefined);
    } finally {
      setBusy(false);
    }
  }
  return <div className="border-t border-white/10 text-xs text-white/90">
    <button type="button" role="menuitem" disabled={busy} onClick={() => void choose()}
      className="block w-full cursor-pointer rounded-lg px-2.5 py-2 text-left font-semibold hover:bg-white/10 disabled:opacity-60">
      {busy ? (isZh ? '處理中…' : 'Working…') : (isZh ? '相同設定的生成紀錄' : 'Matching generations')}
    </button>
    {failed && <p role="alert" className="px-2 py-1 text-amber-300">{isZh ? '請等待生成完成，再重新查詢。' : 'Try again when the canvas is idle.'}</p>}
    {matches?.length === 0 && <p role="status" className="px-2 py-1 text-white/60">{isZh ? '此專案沒有相符的紀錄。' : 'No matches in this project.'}</p>}
    {matches?.map(match => <button type="button" key={match.id} role="menuitem" disabled={busy || match.current}
      className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-white/10 disabled:opacity-60" onClick={() => void choose(match.id)}>
      {match.kind === 'image' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={match.url} className="size-12 rounded object-cover" />
      ) : <video muted playsInline preload="metadata" src={match.url} className="size-12 rounded object-cover" />}
      <span>{match.current ? (isZh ? '目前使用' : 'Current') : (isZh ? '還原輸出' : 'Restore output')}
        <span className="block text-[10px] text-white/60">{new Date(match.createdAt).toLocaleString()}</span>
      </span>
    </button>)}
  </div>;
}
