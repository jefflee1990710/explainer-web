'use client';

import { useContext } from 'react';
import { canvasIssueCode } from '@/service/canvas/core/execution-issue';
import { CanvasNodeActionsContext } from './port-colors';
import { suggestInputConnections } from './missing-input-connections';
import type { ModelNodeCardView } from './model-node-card-view';

const action = 'cursor-pointer rounded-md bg-white/10 px-2 py-1.5 font-semibold text-white hover:bg-white/20';

export function ModelNodeRecovery({ view, blocked }: { view: ModelNodeCardView; blocked: boolean }) {
  const actions = useContext(CanvasNodeActionsContext);
  const { id, data, isZh, spec, status, missingRequiredLabels, setPromptEditorOpen } = view;
  if (!actions || actions.readOnly || actions.isFlowRunning || view.isFlowRunning || view.isBusy || view.referenceUploading) return null;
  const policy = status === 'failed' && canvasIssueCode(data) === 'CONTENT_POLICY';
  const missing = missingRequiredLabels.length > 0 && (blocked || view.selected || status === 'failed');
  if (!missing && !policy) return null;
  const wires = missing && actions.onConnectInputs
    ? suggestInputConnections(view.nodes, view.edges, id, view.catalog) : [];
  const labels = wires.map(edge => spec.inputs.find(port => port.id === edge.targetHandle)?.labels[isZh ? 'zh-Hant' : 'en']);
  const separator = isZh ? '、' : ', ';
  return <div className="nodrag nopan space-y-2 rounded-[10px] bg-white/5 p-2 text-[11px] leading-relaxed text-white/85">
    {missing && <>
      <p role="status">{isZh ? '需要連接或填寫：' : 'Add or connect: '}{missingRequiredLabels.join(separator)}</p>
      {wires.length > 0 && <>
        <p>{isZh ? '找到可連接的輸入：' : 'Found matching inputs for: '}{labels.join(separator)}</p>
        <button type="button" className="cursor-pointer rounded-md bg-[#c6f24b] px-2 py-1.5 font-semibold text-black hover:brightness-105" onClick={() => actions.onConnectInputs?.(id, wires)}>
          {isZh ? '自動連接' : 'Connect automatically'}
        </button>
      </>}
      <details>
        <summary className="cursor-pointer font-semibold text-sky-200">{isZh ? '如何連接？' : 'Show me how'}</summary>
        <p>{isZh ? '從素材或文字節點右側的圓點，拖到此卡片左側對應的輸入圓點。提示詞也可以直接填在卡片內。檢查連線後，再按「執行」。' : 'Drag the dot on the right of a media or text node to the matching input on the left of this card. You can also type a prompt directly on the card. Check the connections before clicking Run.'}</p>
      </details>
    </>}
    {policy && <div className="flex flex-wrap gap-2">
      {actions.onRevisePrompt && <button type="button" className={action} onClick={() => actions.onRevisePrompt?.(id)}>{isZh ? '請助理協助改寫' : 'Help me revise'}</button>}
      {view.promptPort && <button type="button" className={action} onClick={() => setPromptEditorOpen(true)}>{isZh ? '編輯提示詞' : 'Edit prompt'}</button>}
    </div>}
  </div>;
}
