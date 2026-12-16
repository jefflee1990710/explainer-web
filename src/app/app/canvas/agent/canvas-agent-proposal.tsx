'use client';

import { useState } from 'react';
import type { CanvasAgentMessageDto } from '@/model/canvas-agent';

// The browser submits only group indices. The server owns all proposed edits.
export function CanvasAgentProposal({proposal,isZh,disabled,applying=false,note,onDecision}:{
  proposal:NonNullable<CanvasAgentMessageDto['proposal']>;
  isZh:boolean; disabled:boolean; applying?:boolean; note?:string; onDecision:(ids:number[]|null)=>void;
}) {
  const [ids,setIds] = useState(()=>proposal.groups.map((_,i)=>i));
  return <fieldset disabled={disabled} className="w-full min-w-0 space-y-2 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-white/80 disabled:opacity-60">
    <legend className="font-semibold text-[#c6f24b]">{isZh?'確認變更 · 畫布尚未修改':'Review changes · Canvas unchanged'}</legend>
    {applying && <p role="status" aria-live="polite" className="text-[#c6f24b]">{isZh?'正在套用修改…':'Applying edits…'}</p>}
    {note && <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-400/10 p-2 text-rose-200">{note}</p>}
    {proposal.groups.map(({changes,reorder},i)=><div key={i}>
      <label className="flex cursor-pointer items-center gap-2 font-medium">
        <input type="checkbox" className="accent-[#c6f24b]" checked={ids.includes(i)} onChange={e=>setIds(e.target.checked?[...ids,i]:ids.filter(id=>id!==i))}/>
        {isZh?`第 ${i+1} 組`:`Group ${i+1}`} · {changes.length + Number(reorder)}
      </label>
      <ul className="ml-5 mt-1 max-h-40 space-y-1 overflow-auto break-all text-white/65">
        {reorder && <li>{isZh?'調整連線順序':'Reorder links'}</li>}
        {changes.map((change,j)=><li key={j}>{change}</li>)}
      </ul>
    </div>)}
    <p>{isZh?'未選的修改將捨棄。套用不會執行生成。':'Unchecked changes will be discarded. Applying does not run generation.'}</p>
    {proposal.executionRequested && <p>{ids.length===proposal.groups.length ? (isZh?'套用後，請另行確認執行範圍。':'Confirm the execution quote separately after applying.') : (isZh?'只套用部分變更後，請重新要求執行。':'Ask to run again after applying only some changes.')}</p>}
    <div className="flex gap-3">
      <button type="button" disabled={!ids.length} className="rounded-lg bg-[#c6f24b] px-3 py-2 font-semibold text-black disabled:opacity-40" onClick={()=>onDecision(ids)}>{isZh?'套用所選':'Apply selected'} ({ids.length})</button>
      <button type="button" className="hover:underline" onClick={()=>onDecision(null)}>{isZh?'全部拒絕':'Reject all'}</button>
    </div>
  </fieldset>;
}
