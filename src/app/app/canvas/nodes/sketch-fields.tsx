'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { CanvasAspectRatio, CanvasResolution } from '@/model/canvas';
import { AspectRatioSelect } from '@/presentation/components/aspect-ratio-select';
import { canvasModelDisplayName } from '@/service/canvas/catalog/model-names';
import { formatCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { CanvasModelLogo } from '../model-logo';
import { uploadCanvasMediaFile } from '../workspace/upload-canvas-media';
import type { ModelNodeCardView } from './model-node-card-view';
import { NodeImagePreview } from './node-image-preview';
import { SketchBoard } from './sketch-board';
import { sketchModelPatch, sketchModels, sketchRatios, sketchResolutions } from './sketch-options';
import { StylePreviewPicker } from './style-preview-picker';
import { StyleTransferModelDialog } from './style-transfer-model-dialog';

export function SketchFields(view: ModelNodeCardView) {
  const { id, data, catalog, locale, isZh, toolParams, updateToolParam, onUpdateNodeData } = view;
  const [picking, setPicking] = useState(false);
  const { referenceUploading: uploading, setReferenceUploading: setUploading } = view;
  const reference = String(toolParams.referenceUrl ?? '');
  const count = (view.incomingByHandle.get('refImages') ?? 0) + Number(Boolean(reference));
  const models = sketchModels(catalog, count);
  const model = models.find(m => m.id === toolParams.imageModelId);
  const ratios = model ? sketchRatios(model) : [];
  const sizes = model ? sketchResolutions(model) : [];
  const disabled = view.isBusy || view.isFlowRunning || uploading;
  // An upload may finish after other node edits. Merge into the latest settings.
  const latest = useRef(updateToolParam);
  useLayoutEffect(() => { latest.current = updateToolParam; }, [updateToolParam]);

  async function uploadReference(file: File) {
    if (!file.type.startsWith('image/')) return toast.error(isZh ? '請選擇圖片' : 'Choose an image file');
    setUploading(true);
    try {
      const result = await uploadCanvasMediaFile(file);
      if (!result.ok) return toast.error(result.error);
      if (result.mediaKind === 'image') latest.current('referenceUrl', result.url);
    } finally {
      setUploading(false);
    }
  }

  return (
    <fieldset disabled={disabled} className="nodrag nopan min-w-0 space-y-2.5 text-[11px] text-white/75">
      <SketchBoard value={String(toolParams.sketchUrl ?? '')} isZh={isZh} disabled={disabled}
        aspectRatio={data.aspectRatio ?? '16:9'} onChange={url => latest.current('sketchUrl', url)} />
      <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
        {reference ? <NodeImagePreview src={reference} alt={isZh ? '參考圖' : 'Reference'} className="size-10 rounded-md object-contain" /> : null}
        <label className="flex flex-1 cursor-pointer items-center gap-2 hover:text-[#c6f24b] focus-within:ring-1">
          {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
          {reference ? (isZh ? '更換參考圖' : 'Replace reference') : (isZh ? '加入參考圖（選填）' : 'Add reference image (optional)')}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void uploadReference(file);
          }} />
        </label>
        {reference && <button type="button" aria-label={isZh ? '移除參考圖' : 'Remove reference'} onClick={() => {
          const params = { ...toolParams };
          delete params.referenceUrl;
          onUpdateNodeData(id, { toolParams: params });
        }} className="cursor-pointer p-1 hover:text-rose-300"><X className="size-4" /></button>}
      </div>
      <div className="space-y-1">
        <span className="text-white/50">{isZh ? '風格' : 'Style'}</span>
        <StylePreviewPicker value={String(toolParams.styleId ?? 'auto')} isZh={isZh} onChange={style => updateToolParam('styleId', style)} />
      </div>
      <button type="button" onClick={() => setPicking(true)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-[#0b0e14] p-2 text-left hover:border-[#c6f24b]/50">
        {model && <CanvasModelLogo providerModelId={model.providerModelId} className="size-5 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{model ? canvasModelDisplayName(model, locale) : (isZh ? '選擇相容的圖片模型' : 'Choose a compatible image model')}</span>
        {model && <span className="text-white/55">{formatCanvasModelCostUsd(model, { resolution: data.resolution, referenceImages: count + 1 })}</span>}
        <ChevronDown className="size-3" />
      </button>
      <div className="flex gap-2">
        {ratios.length > 0 && <div className="flex-1"><AspectRatioSelect label={isZh ? '比例' : 'Ratio'} options={ratios}
          value={data.aspectRatio ?? '16:9'} onChange={ratio => onUpdateNodeData(id, { aspectRatio: ratio as CanvasAspectRatio, presetId: ratio })} /></div>}
        {sizes.length > 0 && <select aria-label={isZh ? '解析度' : 'Resolution'} value={data.resolution ?? sizes[0]}
          className="flex-1 cursor-pointer rounded-lg border border-white/10 bg-[#0b0e14] px-2 py-1"
          onChange={event => onUpdateNodeData(id, { resolution: event.target.value as CanvasResolution })}>
          {sizes.map(size => <option key={size} value={size}>{size.toUpperCase()}</option>)}
        </select>}
      </div>
      {picking && <StyleTransferModelDialog catalog={models} locale={locale} selectedModelId={model?.id}
        description={isZh ? '只顯示可同時使用草圖及所有參考圖的模型。' : 'These models accept your drawing and all reference images.'}
        onCancel={() => setPicking(false)} onSelect={modelId => {
          const next = models.find(m => m.id === modelId);
          if (next) onUpdateNodeData(id, sketchModelPatch(next, data));
          setPicking(false);
        }} />}
    </fieldset>
  );
}
