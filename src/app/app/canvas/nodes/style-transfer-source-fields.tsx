'use client';

import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { useEffect } from 'react';
import { videoStyleOptions } from './video-style-options';
import { CanvasTextDialogField } from './canvas-text-dialog-field';

// Keep the content image and the optional style reference on separate ports.
export function StyleTransferSourceFields({id, params, update, isZh, disabled, wired}: {
  id:string; params:Record<string,unknown>; update:(patch:Record<string,unknown>)=>void;
  isZh:boolean; disabled:boolean; wired:boolean;
}) {
  const mode = String(params.styleMode ?? 'preset');
  const refresh = useUpdateNodeInternals();
  useEffect(() => { refresh(id); }, [refresh,id,mode]);
  const field = 'nodrag nowheel block w-full rounded border border-white/10 bg-[#0b0e14] p-1.5 text-xs text-white';
  return <fieldset disabled={disabled} className="space-y-2 text-xs text-white/70">
    <label>{isZh?'風格來源':'Style source'}<select className={field} value={mode} onChange={e=>update({styleMode:e.target.value,styleId:params.styleId ?? 'auto'})}>
      <option value="preset">{isZh?'預設風格':'Preset style'}</option><option value="prompt">{isZh?'自訂描述':'Style prompt'}</option><option value="reference">{isZh?'參考圖片':'Reference image'}</option>
    </select></label>
    {mode==='preset' && <select aria-label={isZh?'風格':'Style'} className={field} value={String(params.styleId ?? 'auto')} onChange={e=>update({styleMode:'preset',styleId:e.target.value})}>
      <option value="auto">{isZh?'自動':'Automatic'}</option>{videoStyleOptions(isZh).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
    </select>}
    {mode==='prompt' && <CanvasTextDialogField isZh={isZh} disabled={disabled} ariaLabel={isZh?'風格描述':'Style prompt'} dialogLabel={isZh?'風格描述':'Style prompt'} className={field} value={String(params.stylePrompt ?? '')} onValue={stylePrompt=>update({stylePrompt})}/>}
    <div className={mode==='reference' || wired ? 'relative' : 'invisible relative h-0'}>
      <Handle type="target" id="refImages" position={Position.Left} isConnectable={!disabled && mode==='reference'} style={{left:-13,backgroundColor:'#38bdf8'}}/>
      {isZh?'風格參考圖':'Style reference'} · {mode!=='reference' ? (isZh?'未使用':'Inactive') : wired ? (isZh?'已連接':'Connected') : (isZh?'未連接':'Not connected')}
    </div>
  </fieldset>;
}
