'use client';

import { lazy, Suspense, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera } from 'lucide-react';
import { resolveNodeInputs } from '@/service/canvas/core/graph';
import { isGenerationInputPatch } from '@/service/canvas/core/stale-outputs';
import { cameraV1Schema, DEPTH_ESTIMATION_MODEL_ID, reframeEditorVersion, reframeModels, reframeRatio, reframeSizes } from '@/service/canvas/core/depth-reframe';
import { formatCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { CanvasNodeActionsContext } from './port-colors';
import type { ModelNodeCardView } from './model-node-card-view';
import { NodeImagePreview } from './node-image-preview';

// The editor is the only entry point to Three.js, never loaded for idle cards.
const Editor = lazy(() => import('./reframe-editor').then(m => ({ default: m.ReframeEditor })));

export function ReframeFields(view: ModelNodeCardView) {
  const { id, nodes, edges, catalog, isZh, toolParams, onUpdateNodeData } = view;
  const actions = useContext(CanvasNodeActionsContext);
  const workspace = !actions?.readOnly && actions?.reframe;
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
  const key = JSON.stringify([sources, saved, check.inputs, toolParams.imageModelId, resolution, view.data?.lastJobId]);
  const disabled = !originalImage || !depthMap || originalImage === depthMap || unknownSource || view.isBusy || view.isFlowRunning;
  const close = () => setSession(undefined);
  const select = 'min-w-0 rounded-lg border border-white/10 bg-[#0b0e14] p-2';
  return <div className="nodrag nopan space-y-2 text-[11px] text-white/70">
    {originalImage && <NodeImagePreview src={originalImage} alt={isZh ? '原圖' : 'Original Image'} className="h-32 w-full rounded-lg bg-black/30 object-contain"
      onLoad={({currentTarget}) => setPhoto({ url:originalImage,width:currentTarget.naturalWidth,height:currentTarget.naturalHeight,ratio:reframeRatio(currentTarget.naturalWidth,currentTarget.naturalHeight) })} />}
    <p>{unknownSource ? (isZh ? '無法確認深度圖來源，請更換。' : 'Replace the depth map: its source is unknown.')
      : (isZh ? '連接原圖及對齊的同尺寸灰階深度圖（近白遠黑），可免費匯出 PNG。' : 'Connect the original and a matching grayscale depth map (near white, far black). PNG export is free.')}</p>
    <fieldset disabled={view.isBusy || view.isFlowRunning || actions?.readOnly} className="flex min-w-0 gap-1">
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
      : model && <p>{ratio} · {isZh ? '生成預估' : 'Estimated generation'} {formatCanvasModelCostUsd(model,{resolution,referenceImages:count+2})}</p>}
    <p>{isZh ? '請在編輯器內按「生成 AI 圖片」並確認費用；「僅儲存機位」不會生成。近標準比例以顯示畫幅生成，原圖與快照不裁切。' : 'Generate inside the editor and confirm the cost. Save camera only does not generate. Near-standard sources use the displayed ratio; originals and snapshots are not cropped.'}</p>
    <button type="button" disabled={disabled} onClick={() => setSession(key)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#c6f24b] py-2 font-bold text-[#11141b] disabled:opacity-40">
      <Camera className="size-4" />{isZh ? '編輯機位' : 'Edit Camera'}
    </button>
    {session && createPortal(<Suspense fallback={<button type="button" className="fixed inset-0 z-50 bg-black/70 text-white" onClick={close}>{isZh ? '載入中… 取消' : 'Loading… Cancel'}</button>}>
      <Editor originalImage={originalImage ?? ''} depthMap={depthMap ?? ''} derivedFrom={derivedFrom} initial={saved} isZh={isZh}
        sourceDimensions={loaded ? photo : undefined} generationIssue={generationIssue}
        blocked={disabled || key !== session} onClose={close} onApply={camera => {
          onUpdateNodeData(id, { toolParams: { ...toolParams, camera, cameraSources: sources } });
          close();
        }} onGenerate={workspace && model && ratio && !generationIssue ? async (camera,png,scene) => {
          const { uploadCanvasMediaFile } = await import('../workspace/upload-canvas-media');
          const { quoteReframe,confirmReframe } = await import('@/presentation/actions/canvas');
          await workspace.save();
          if (!scene.current()) return;
          const upload = await uploadCanvasMediaFile(new File([png],'reframe.png',{ type:'image/png' }));
          if (!upload.ok) throw Error(upload.error);
          const quote = await quoteReframe({ canvasId:workspace.canvasId,nodeId:id,camera,snapshotUrl:upload.url,
            editorVersion:await reframeEditorVersion(view.data,check.inputs),
            originalVersion:scene.originalVersion,depthVersion:scene.depthVersion });
          const detail = `${model.name} · ${isZh ? '原圖' : 'Source'} ${photo?.width} × ${photo?.height} px → ${isZh ? 'AI 畫幅' : 'AI output'} ${ratio} · ${resolution?.toUpperCase() ?? 'Default'} · USD $${quote.costUsd.toFixed(4)}`;
          if (!scene.current() || !window.confirm(`${isZh ? '確認生成並扣款？' : 'Generate and charge?'}\n${detail}`)) return;
          try {
            await confirmReframe(quote.quoteId);
            // Mirror the committed edit without autosaving an old copy of the node.
            if (scene.current() && isGenerationInputPatch(view.data, { toolParams: { ...toolParams, camera, cameraSources: sources } })) {
              workspace.markStale([id]);
            }
            close();
          }
          finally { workspace.refresh(); }
        } : undefined} />
    </Suspense>, document.body)}
  </div>;
}
