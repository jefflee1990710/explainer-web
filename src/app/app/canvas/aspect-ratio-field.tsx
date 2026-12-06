"use client";

import type { CanvasAspectRatio } from '@/model/canvas';
import { AspectRatioSelect } from '@/presentation/components/aspect-ratio-select';
import { DIALOG_LABEL } from './scro-dialog-shell';

// Director nodes and their setup dialogs share the same supported ratios.
export function AspectRatioField({isZh,value,onChange}:{isZh:boolean; value:CanvasAspectRatio; onChange:(value:CanvasAspectRatio)=>void}) {
  const label=isZh?'比例':'Ratio';
  return <div className={DIALOG_LABEL}>{label}<AspectRatioSelect label={label} value={value} options={['9:16','16:9','1:1']} onChange={v=>onChange(v as CanvasAspectRatio)} /></div>;
}
