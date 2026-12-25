"use client";

import { ChevronRight, Clock3, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

// Events mark tool starts. They do not prove that a draft was saved or paid work ran.
const tools: Record<string, [string, string]> = {
  get_canvas: ['Read canvas', '讀取畫布'],
  get_node_detail: ['Read node details', '查看節點內容'],
  get_execution_status: ['Check run status', '查看執行狀態'],
  list_models: ['Look up models', '查詢可用模型'],
  list_assets: ['Browse assets', '查看素材庫'],
  browse_webpage: ['Inspect web design', '分析網頁設計'],
  analyze_audio: ['Analyze audio', '分析音訊'],
  analyze_reference_video: ['Break down reference video', '拆解參考影片'],
  extract_video_frames: ['Sample video frames', '擷取影片畫面'],
  compare_media: ['Compare media', '比較素材'],
  evaluate_generation: ['Review generation', '檢查生成品質'],
  verify_canvas_changes: ['Verify canvas changes', '驗證畫布修改'],
  canvas_history_diff: ['Compare canvas versions', '比較畫布版本'],
  search_stock_media: ['Find stock media', '搜尋圖庫與影片素材'],
  search_prompt_library: ['Search prompt library', '搜尋提示詞庫'],
  web_search: ['Search the web', '搜尋網頁'],
  web_fetch: ['Read web page', '讀取網頁'],
  inspect_output: ['Inspect output', '檢查輸出內容'],
  validate_workflow: ['Check workflow', '檢查工作流程'],
  estimate_workflow_cost: ['Check billing', '檢查計費方式'],
  request_execution: ['Prepare confirmation', '準備執行確認'],
  add_prompt_node: ['Add prompt', '新增提示詞'],
  add_model_node: ['Add model node', '新增模型節點'],
  add_media_node: ['Add media', '加入媒體'],
  add_scro_group: ['Add Scro group', '新增 Scro 群組'],
  update_node: ['Edit node', '編輯節點'],
  delete_node: ['Remove node', '移除節點'],
  connect: ['Connect nodes', '連接節點'],
  disconnect: ['Disconnect nodes', '移除節點連線'],
  detach_director: ['Detach director', '解除導演連結'],
  update_director_clips: ['Edit clips', '調整片段'],
  update_explainer_settings: ['Edit explainer settings', '調整解說影片設定'],
  update_settings: ['Edit settings', '調整設定'],
  update_group_nodes: ['Edit grouped nodes', '編輯群組內的節點'],
  group_nodes: ['Group nodes', '將節點分組'],
  update_group: ['Edit group', '編輯群組'],
  ungroup: ['Ungroup nodes', '解散群組'],
  delete_group: ['Remove group', '移除群組'],
  batch_delete_nodes: ['Remove multiple nodes', '批次移除節點'],
  batch_update_nodes: ['Edit multiple nodes', '批次編輯節點'],
  batch_add_nodes: ['Add multiple nodes', '批次新增節點'],
  arrange_layout: ['Arrange canvas', '整理畫布佈局'],
  create_scene: ['Draft scene', '建立場景草稿'],
  duplicate_scene: ['Copy scene', '複製場景'],
  update_project_memory: ['Update project notes', '更新專案筆記'],
  save_creative_plan: ['Draft creative plan', '擬訂創作計畫'],
  save_remaining_work: ['Note remaining tasks', '記錄待辦事項'],
  ask_user: ['Prepare a question', '整理需要確認的問題'],
};

export function CanvasAgentProgress({ labels, startedAt, finishedAt, isZh, stopping }: {
  labels: readonly string[];
  startedAt: number;
  finishedAt?: number;
  isZh: boolean;
  stopping?: boolean;
}) {
  const active = finishedAt === undefined;
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = window.requestAnimationFrame(tick);
    const timer = window.setInterval(tick, 1000);
    return () => { window.cancelAnimationFrame(first); window.clearInterval(timer); };
  }, [active, startedAt]);

  const seconds = Math.max(0, Math.floor(((finishedAt ?? now) - startedAt) / 1000));
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const describe = (label: string) => tools[label]?.[isZh ? 1 : 0] ?? label.replaceAll('_', ' ');
  const count = labels.length;
  // Merge adjacent calls only, preserving the sequence of different tools.
  const groups: { label: string; start: number; total: number }[] = [];
  labels.forEach((label, start) => {
    const last = groups.at(-1);
    if (last?.label === label) last.total++;
    else groups.push({ label, start, total: 1 });
  });
  const format = ({ label, total }: typeof groups[number]) =>
    `${describe(label)}${total > 1 ? ` ×${total}` : ''}`;
  const latest = groups.at(-1);
  const title = active && stopping ? (isZh ? '正在停止…' : 'Stopping…')
    : latest ? format(latest) : active ? (isZh ? '思考中…' : 'Thinking…') : (isZh ? '處理紀錄' : 'Activity');
  const status = <>
    {active ? <LoaderCircle aria-hidden className="size-3.5 shrink-0 text-[#c6f24b] motion-safe:animate-spin" />
      : <Clock3 aria-hidden className="size-3.5 shrink-0" />}
    <span role="status" className="min-w-0 truncate">{title}</span>
    {groups.length > 1 && <span className="shrink-0 text-white/55">{isZh ? `${count} 步` : `${count} ${count === 1 ? 'step' : 'steps'}`}</span>}
    <span className="ml-auto shrink-0 tabular-nums text-white/60">{elapsed}</span>
  </>;
  return <div className="min-w-0 text-xs leading-5 text-white/75">
    {groups.length > 1 ? <details className="group/progress" key={startedAt} open={active}>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-1 py-1 hover:bg-white/5 focus-visible:outline-[#c6f24b] [&::-webkit-details-marker]:hidden">
        {status}
        <ChevronRight aria-hidden className="size-3.5 shrink-0 group-open/progress:rotate-90" />
      </summary>
      <ol className="ml-2.5 max-h-36 list-decimal overflow-y-auto border-l border-white/10 pl-7 text-white/65 marker:text-white/45">
        {groups.slice(0, -1).map(group => <li key={group.start} className="break-words">{format(group)}</li>)}
      </ol>
    </details> : <div className="flex items-center gap-2 px-1 py-1">{status}</div>}
    {active && !stopping && seconds >= 30 && <p className="px-1 text-white/60">
      {isZh ? '這次需要多一點時間。你可以繼續輸入下一則訊息。' : 'This is taking a little longer. You can keep typing your next message.'}
    </p>}
  </div>;
}
