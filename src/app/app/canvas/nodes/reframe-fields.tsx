'use client';

import { lazy, Suspense, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Loader2, Play, RotateCcw } from 'lucide-react';
import { resolveNodeInputs } from '@/service/canvas/core/graph';
import { cameraV1Schema, DEPTH_ESTIMATION_MODEL_ID, reframeModels, reframeRatio, reframeSizes } from '@/service/canvas/core/depth-reframe';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { useReframeRun } from './use-reframe-run';
import { CanvasNodeActionsContext } from './port-colors';
import type { ModelNodeCardView } from './model-node-card-view';
import { NodeImagePreview } from './node-image-preview';

// Both the editor and offscreen Run load Three.js only on demand.
const Editor = lazy(() => import('./reframe-editor').then(m => ({ default: m.ReframeEditor })));

export function ReframeFields(view: ModelNodeCardView) {
  const { id, nodes, edges, catalog, isZh, toolParams, onUpdateNodeData } = view;
  const actions = useContext(CanvasNodeActionsContext);
  const workspace = actions?.readOnly ? undefined : actions?.reframe;
  const [session, setSession] = useState<string>();
  const [photo, setPhoto] = useState<{ url: string; width: number; height: number; ratio?: string }>();
  const check = resolveNodeInputs(id, nodes, edges, catalog);
  const { originalImage, depthMap } = check.inputs;
  const mapId = edges.find(e => e.target === id && e.targetHandle === 'depthMap')?.source;
  const map = nodes.find(n => n.id === mapId)?.data;
  const derivedFrom = map?.outputMeta?.url === depthMap ? map?.outputMeta?.derivedFrom : undefined;
  const unknownSource = map?.modelId === DEPTH_ESTIMATION_MODEL_ID && !derivedFrom;
  const saved = cameraV1Schema.safeParse(toolParams.camera).data;
  const sources = { originalImage, depthMap, ...(derivedFrom ? { derivedFrom } : {}) };
  const count = edges.filter(e => e.target === id && e.targetHandle === 'refImages').length;
  const loaded = photo && photo.url === originalImage;
  const ratio = loaded ? photo.ratio : undefined;
  const models = reframeModels(catalog, count, ratio);
  const model = models.find(m => m.id === toolParams.imageModelId);
  const sizes = model ? reframeSizes(model) : [];
  const resolution = view.data?.resolution;
  const generationIssue = !workspace ? (isZh ? '目前工作區無法生成（可能為唯讀模式）。' : 'Generation is unavailable in this workspace (it may be read-only).')
    : !loaded ? (isZh ? '請等待原圖載入後重新開啟。' : 'Wait for the original image to load, then reopen.')
    : !ratio ? (isZh ? '原圖比例不在標準畫幅的 1% 容差內；仍可免費匯出。' : 'Source ratio is not within 1% of a standard aspect ratio. Free export is still available.')
    : !models.length ? (isZh ? '沒有模型支援此畫幅或參考圖張數。' : 'No model supports this ratio or reference count.')
    : !model || (model.supportsResolution ? !sizes.some(size => size === resolution) : resolution !== undefined)
      ? (isZh ? '請在卡片選擇相容的圖片模型及解析度後重新開啟。' : 'Choose a compatible image model and resolution on the card, then reopen the editor.')
    : !check.ok ? (isZh ? '輸入尚未就緒，請檢查連線後重新開啟。' : 'Inputs are not ready. Check connections, then reopen.') : undefined;
  const previous = toolParams.cameraSources as Partial<typeof sources> | undefined;
  const stale = toolParams.camera !== undefined && (!saved || previous?.originalImage !== originalImage ||
    previous?.depthMap !== depthMap || previous?.derivedFrom !== derivedFrom);
  const expected = model ? estimateCanvasModelCostUsd(model, { resolution, referenceImages: count + 2 }) : 0;
  const key = JSON.stringify([workspace?.canvasId, id, sources, saved, previous, check.inputs, toolParams.imageModelId, resolution, expected, view.data?.lastJobId]);
  const disabled = !originalImage || !depthMap || originalImage === depthMap || unknownSource || view.isBusy || view.isFlowRunning;
  const close = () => setSession(undefined);
  const price = expected > 0 && Number.isFinite(expected) ? `$${expected.toFixed(4)}` : undefined;
  const issue = generationIssue ?? (view.upstreamState === null || view.upstreamState?.length || view.wait || view.referenceUploading
    ? (isZh ? '請先更新上游輸出。' : 'Update upstream outputs first.') : undefined);
  const blocked = !!(disabled || issue || !price || (session && key !== session));
  const submission = useReframeRun({ view, workspace, inputs: check.inputs, sources, saved, key, expected, blocked, stale, close });
  const running = submission.busy || view.isBusy;
  const Icon = running ? Loader2 : view.isRerun ? RotateCcw : Play;
  const label = running ? (isZh ? '執行中…' : 'Running…') : view.isRerun ? (isZh ? '重新執行' : 'Re-run') : (isZh ? '執行' : 'Run');
  const select = 'min-w-0 rounded-lg border border-white/10 bg-[#0b0e14] p-2';
  return <div className="nodrag nopan space-y-2 text-[11px] text-white/70">
    {originalImage && <NodeImagePreview src={originalImage} alt={isZh ? '原圖' : 'Original Image'} className="h-32 w-full rounded-lg bg-black/30 object-contain"
      onLoad={({currentTarget}) => setPhoto({ url:originalImage,width:currentTarget.naturalWidth,height:currentTarget.naturalHeight,ratio:reframeRatio(currentTarget.naturalWidth,currentTarget.naturalHeight) })} />}
    <p>{unknownSource ? (isZh ? '無法確認深度圖來源，請更換。' : 'Replace the depth map: its source is unknown.')
      : (isZh ? '連接原圖及對齊的同尺寸灰階深度圖（近白遠黑），可免費匯出 PNG。' : 'Connect the original and a matching grayscale depth map (near white, far black). PNG export is free.')}</p>
    <fieldset disabled={running || view.isFlowRunning || actions?.readOnly} className="flex min-w-0 gap-1">
      <select aria-label={isZh ? '圖片模型' : 'Image model'} className={`${select} flex-1`} value={model?.id ?? ''} onChange={e => {
        const next = models.find(m => m.id === e.target.value);
        const options = next ? reframeSizes(next) : [];
        onUpdateNodeData(id, { toolParams:{ ...toolParams,imageModelId:next?.id }, resolution:options.find(r => r === '2k') ?? options[0] });
      }}>
        <option value="">{isZh ? '選擇 AI 圖片模型' : 'Choose AI image model'}</option>
        {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {!!sizes.length && <select aria-label={isZh ? '解析度' : 'Resolution'} className={select} value={resolution ?? ''}
        onChange={e => onUpdateNodeData(id,{ resolution:sizes.find(r => r === e.target.value) })}>
        {sizes.map(r => <option key={r} value={r}>{r.toUpperCase()}</option>)}
      </select>}
    </fieldset>
    {loaded && (!ratio || !models.length) ? <p>{isZh ? '沒有支援此比例或圖片張數的模型，仍可免費匯出。' : 'No model supports this ratio or image count. Free export is still available.'}</p>
      : price && <p>{loaded && `${photo.width} × ${photo.height} → `}{ratio} · {isZh ? '生成預估' : 'Estimated generation'} {price}</p>}
    <button type="button" disabled={disabled || submission.busy} onClick={() => { submission.clearError(); setSession(key); }} className="flex w-full items-center justify-center gap-2 rounded-lg bg-white/10 py-2 font-bold text-white disabled:opacity-40">
      <Camera className="size-4" />{isZh ? '編輯機位' : 'Edit Camera'}
    </button>
    {stale ? <p role="alert" className="text-amber-300">{isZh ? '已存機位與來源不符。請編輯並重新儲存機位。' : 'Saved camera sources changed. Edit and save the camera again.'}</p>
      : <p>{saved ? (isZh ? '已存機位' : 'Saved camera') : (isZh ? '原始機位' : 'Original camera')} · {isZh ? '按執行即按顯示費用生成。' : 'Run generates at the displayed price.'}</p>}
    {issue && loaded && ratio && <p className="text-amber-300">{issue}</p>}
    {!session && submission.error && <p role="alert" className="text-rose-300">{submission.error}</p>}
    <button type="button" disabled={blocked || stale || submission.busy || !!session} onClick={() => void submission.run()}
      className={`nodrag flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:bg-white/8 disabled:text-white/40 ${view.isRerun ? 'bg-sky-500/12 text-sky-200 hover:bg-sky-500/20' : 'bg-[#c6f24b] text-[#11141b] hover:brightness-105'}`}>
      <Icon className={`size-3.5 ${running ? 'animate-spin' : ''}`} /><span>{label}{price && ` · ${price}`}</span>
    </button>
    {session && createPortal(<Suspense fallback={<button type="button" className="fixed inset-0 z-50 bg-black/70 text-white" onClick={close}>{isZh ? '載入中… 取消' : 'Loading… Cancel'}</button>}>
      <Editor originalImage={originalImage ?? ''} depthMap={depthMap ?? ''} derivedFrom={derivedFrom} initial={stale ? undefined : saved} isZh={isZh}
        sourceDimensions={loaded ? photo : undefined} generationIssue={issue} price={price} readOnly={actions?.readOnly} submitError={submission.error}
        blocked={disabled || key !== session} onClose={close} onApply={camera => {
          onUpdateNodeData(id, { toolParams: { ...toolParams, camera, cameraSources: sources } });
          close();
        }} onGenerate={blocked ? undefined : (camera, png, scene) => submission.run({ camera, png, ...scene })} />
    </Suspense>, document.body)}
  </div>;
}
