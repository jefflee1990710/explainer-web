import type { FfmpegParamField } from './ffmpeg-param-field-table';

const pip = (params: Record<string, unknown>) => params.ffmpegLayout === 'pip';

export const LAYOUT_FIELDS: Record<string, FfmpegParamField[]> = {
  'ffmpeg:layout': [
    { key: 'ffmpegLayout', zh: '版面', en: 'Layout', kind: 'select', def: 'side-by-side', options: [
      ['side-by-side', '左右分割', 'Side by side'], ['stacked', '上下分割', 'Stacked'],
      ['grid', '四格（2–4 段）', 'Grid (2–4)'], ['pip', '子母畫面', 'Picture in picture'],
    ] },
    { key: 'ffmpegAspect', zh: '畫面比例', en: 'Aspect ratio', kind: 'select', def: '16:9', options: [
      ['16:9', '16:9', '16:9'], ['9:16', '9:16', '9:16'], ['1:1', '1:1', '1:1'],
    ] },
    { key: 'ffmpegLayoutFit', zh: '縮放', en: 'Fit', kind: 'select', def: 'cover', options: [
      ['cover', '裁切填滿', 'Cover'], ['contain', '保留全圖', 'Contain'],
    ] },
    { key: 'ffmpegLayoutAudio', zh: '音訊', en: 'Audio', kind: 'select', def: 'first', options: [
      ['first', '第一段', 'First video'], ['mix', '混音', 'Mix'], ['mute', '靜音', 'Mute'],
    ] },
    { key: 'ffmpegPipCorner', zh: '小畫面位置', en: 'Inset corner', kind: 'select', def: 'bottom-right', show: pip, options: [
      ['top-left', '左上', 'Top left'], ['top-right', '右上', 'Top right'],
      ['bottom-left', '左下', 'Bottom left'], ['bottom-right', '右下', 'Bottom right'],
    ] },
    { key: 'ffmpegPipScale', zh: '小畫面比例', en: 'Inset scale', kind: 'number', def: 0.3, min: 0.1, max: 0.5, step: 0.05, show: pip },
  ],
};
