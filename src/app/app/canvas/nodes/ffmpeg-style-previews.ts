import { isSubtitleLook, systemTextStylePreview } from '@/service/director/subtitle-look';
import type { CanvasPreviewOption } from './canvas-preview-select';
import type { FfmpegParamField } from './ffmpeg-param-field-table';

// Small diagrams mirror the four callout shapes without needing a rendered clip.
const callouts: Record<string, string> = {
  spotlight: '<path fill="#0009" fill-rule="evenodd" d="M0 0h72v48H0z M16 12h40v24H16z"/>',
  box: '<rect x="16" y="12" width="40" height="24" stroke="gold" stroke-width="3" fill="none"/>',
  arrow: '<path fill="gold" d="M10 21h36v-9l16 12-16 12v-9H10z"/>',
  underline: '<path stroke="gold" stroke-width="3" d="M14 36h44"/>',
};

export function fieldPreviewOptions(field: FfmpegParamField, isZh: boolean): CanvasPreviewOption[] | undefined {
  if (field.key !== 'subtitleLook' && field.key !== 'ffmpegCalloutStyle') return;
  return field.options?.map(([value, zh, en]) => {
    const label = isZh ? zh : en;
    if (isSubtitleLook(value)) return { value, label, previewUrl: systemTextStylePreview(value), previewFit: 'contain' };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 48"><rect width="72" height="48" fill="#50617c"/><circle cx="36" cy="24" r="8" fill="#bfdbfe"/>${callouts[value]}</svg>`;
    return { value, label, previewUrl: `data:image/svg+xml,${encodeURIComponent(svg)}` };
  });
}

// Approximate the grades on one shared still, so changes are easy to compare.
export function gradeOptions(isZh: boolean, transform = false): CanvasPreviewOption[] {
  const soft = { value: transform ? 'h3-soft' : 'jutsu', label: transform ? 'H3 Soft' : isZh ? 'H3 Soft（換角／換場）' : 'H3 Soft (Swap / Teleport)', previewFilter: 'contrast(.92) saturate(.88) brightness(1.05)' };
  const options = transform ? [
    { value: 'none', label: isZh ? '原色' : 'Original Color' }, soft,
  ] : [
    soft,
    { value: 'talking-head', label: isZh ? '口播膠片質感' : 'Talking head sensor texture', previewFilter: 'contrast(1.1) sepia(.12)' },
    { value: 'talking-head-selfie', label: isZh ? '口播自拍手機質感' : 'Talking head selfie texture', previewFilter: 'brightness(1.12) saturate(1.2)' },
  ];
  return options.map(option => ({ ...option, previewUrl: '/hero/styles/realistic.webp', sublabel: isZh ? '效果示意' : 'Approximate preview' }));
}
