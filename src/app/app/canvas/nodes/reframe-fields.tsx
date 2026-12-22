'use client';

import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera } from 'lucide-react';
import { resolveNodeInputs } from '@/service/canvas/core/graph';
import { cameraV1Schema, DEPTH_ESTIMATION_MODEL_ID } from '@/service/canvas/core/depth-reframe';
import type { ModelNodeCardView } from './model-node-card-view';
import { NodeImagePreview } from './node-image-preview';

// The editor is the only entry point to Three.js, never loaded for idle cards.
const Editor = lazy(() => import('./reframe-editor').then(m => ({ default: m.ReframeEditor })));

export function ReframeFields(view: ModelNodeCardView) {
  const { id, nodes, edges, catalog, isZh, toolParams, onUpdateNodeData } = view;
  const [session, setSession] = useState<string>();
  const { inputs: { originalImage, depthMap } } = resolveNodeInputs(id, nodes, edges, catalog);
  const mapId = edges.find(e => e.target === id && e.targetHandle === 'depthMap')?.source;
  const map = nodes.find(n => n.id === mapId)?.data;
  const derivedFrom = map?.outputMeta?.url === depthMap ? map?.outputMeta?.derivedFrom : undefined;
  const unknownSource = map?.modelId === DEPTH_ESTIMATION_MODEL_ID && !derivedFrom;
  const saved = cameraV1Schema.safeParse(toolParams.camera).data;
  const sources = { originalImage, depthMap, ...(derivedFrom ? { derivedFrom } : {}) };
  const key = JSON.stringify([sources, saved]);
  const disabled = !originalImage || !depthMap || originalImage === depthMap || unknownSource || view.isBusy || view.isFlowRunning;
  const close = () => setSession(undefined);
  return <div className="nodrag nopan space-y-2 text-[11px] text-white/70">
    {originalImage && <NodeImagePreview src={originalImage} alt={isZh ? '原圖' : 'Original Image'} className="h-32 w-full rounded-lg bg-black/30 object-contain" />}
    <p>{unknownSource ? (isZh ? '無法確認深度圖來源，請更換。' : 'Replace the depth map: its source is unknown.')
      : (isZh ? '連接原圖及對齊的同尺寸灰階深度圖（近白遠黑），可免費匯出 PNG。' : 'Connect the original and a matching grayscale depth map (near white, far black). PNG export is free.')}</p>
    <button type="button" disabled={disabled} onClick={() => setSession(key)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#c6f24b] py-2 font-bold text-[#11141b] disabled:opacity-40">
      <Camera className="size-4" />{isZh ? '編輯機位' : 'Edit Camera'}
    </button>
    {session && createPortal(<Suspense fallback={<button type="button" className="fixed inset-0 z-50 bg-black/70 text-white" onClick={close}>{isZh ? '載入中… 取消' : 'Loading… Cancel'}</button>}>
      <Editor originalImage={originalImage ?? ''} depthMap={depthMap ?? ''} derivedFrom={derivedFrom} initial={saved} isZh={isZh}
        blocked={disabled || key !== session} onClose={close} onApply={camera => {
          onUpdateNodeData(id, { toolParams: { ...toolParams, camera, cameraSources: sources } });
          close();
        }} />
    </Suspense>, document.body)}
  </div>;
}
