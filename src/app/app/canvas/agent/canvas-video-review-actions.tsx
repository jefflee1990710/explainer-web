'use client';

import type { CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { nodeMediaUrl } from '@/service/canvas/core/media-meta';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';

// Inline node mentions scope visual inspection without consuming composer attachments.
export function CanvasVideoReviewActions({ node, models, disabled, isZh, onAsk }: {
  node?: CanvasNode;
  models?: readonly CanvasModelSpec[];
  disabled: boolean;
  isZh: boolean;
  onAsk: (text: string) => void;
}) {
  if (!node) return null;
  const { data } = node;
  const spec = node.type === 'model' && data.modelId ? findCanvasModel(data.modelId, models) : undefined;
  const kind = node.type === 'media' ? data.mediaKind : data.outputKind ?? spec?.output.type;
  if (kind !== 'video') return null;
  const prompt = node.type === 'model' && (spec ? spec.category === 'video' || spec.inputs.some(port => port.id === 'prompt') : !!data.prompt);
  const output = nodeMediaUrl(node) && !isOutputStale(data) && !data.mediaUpload &&
    (!data.status || data.status === 'completed' || data.status === 'idle');
  if (!prompt && !output) return null;
  const review = isZh
    ? '生成前請用 get_node_detail 讀取影片節點和連入的提示詞，核對時間軸有無空檔、重疊、動作過密或超出片長，找出風格、鏡頭與負面提示詞衝突。逐項引用原句並提供具體修正和可直接貼上的完整提示詞。缺資料請說明。只審查，不修改或執行。'
    : 'Before generation, use get_node_detail on the video and wired prompts. Check timeline gaps, overlaps, pacing and duration overruns, plus style, camera and negative prompt conflicts. Quote each issue, suggest actionable fixes and give a paste-ready revised prompt. Flag missing inputs. Review only, no edits or runs.';
  const continuity = isZh
    ? '請用 get_node_detail 確認預期風格，再用 inspect_output（continuity=true）分析風格連貫性。比對取樣畫面，區分刻意轉場與意外的角色、畫風、色調或光線偏移。每項列出前後取樣時間、可見證據、信心和修正建議。只根據取樣判斷，無異常或無法檢查請明說。超過 120 秒請詢問區間。不要修改或執行。'
    : 'Use get_node_detail for intended style, then inspect_output with continuity=true for style continuity. Distinguish intentional transitions from unintended drift in character, rendering, palette or lighting. Give before/after sample timestamps, visible evidence, confidence and a fix per issue. Limit conclusions to samples. Say if none observed or inspection unavailable. For videos longer than 120s ask for a specific interval of up to 120s. No edits or runs.';
  const ask = (text: string) => onAsk(`[node:${node.id}] ${text}`);
  const style = 'min-h-9 flex-1 rounded-lg border border-white/15 bg-[#161d29] px-2 py-1 text-xs text-slate-200 hover:border-[#c6f24b]/50 focus-visible:ring-2 focus-visible:ring-[#c6f24b] disabled:opacity-50';
  return <div role="group" aria-label={isZh ? '詢問 AI 檢查所選影片' : 'Ask AI about selected video'} className="flex shrink-0 gap-2 px-3 py-1">
    {prompt && <button type="button" disabled={disabled} className={style} onClick={() => ask(review)}>{isZh ? 'AI 影片提示詞審查' : 'AI Video Prompt Review'}</button>}
    {output && <button type="button" disabled={disabled} className={style} onClick={() => ask(continuity)}>{isZh ? '風格連貫性分析' : 'Style Continuity Analysis'}</button>}
  </div>;
}
