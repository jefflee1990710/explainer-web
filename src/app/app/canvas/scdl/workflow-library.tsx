'use client';
import { displayModelText } from '@/service/canvas/core/model-display';
import { useState } from 'react';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { importWorkflow } from '@/service/canvas/core/scdl/workflows';

type Entry={id:string;mine:boolean;file:string};
type Props={isZh:boolean;preview:string;load:(g:CanvasAgentGraph)=>void};
export function WorkflowLibrary({isZh,preview,load}:Props) {
  const [scope,setScope]=useState('team');
  const [items,setItems]=useState<Entry[]>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const t=(zh:string,en:string)=>isZh?zh:en;
  const audience=scope==='team'?t('此畫布成員','Canvas members'):t('所有已登入使用者','All signed-in users');
  // No remote action until the user explicitly browses, publishes or withdraws.
  async function update(action:'browse'|'publish'|'withdraw',id='') {
    if(action==='publish'&&!window.confirm(`${t('確認發布匿名範本？','Publish anonymous template?')} ${audience}`))return;
    if(action==='withdraw'&&!window.confirm(t('撤回範本？','Withdraw template?')))return;
    setPending(true);setError('');
    try {
      const canvas=new URLSearchParams(window.location.search).get('id')??'';
      const api=await import('@/presentation/actions/canvas-workflows');
      if(action==='publish')await api.publishWorkflow(scope,canvas,preview,true);
      if(action==='withdraw')await api.withdrawWorkflow(scope,canvas,id);
      setItems(await api.listWorkflows(scope,canvas));
    } catch(e){setItems(undefined);setError(e instanceof Error?e.message:String(e));}
    finally {setPending(false);}
  }
  function download(){
    const url=URL.createObjectURL(new Blob([preview],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='scro-workflow.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <fieldset disabled={pending} className="min-w-0 space-y-2 border-t border-slate-700 pt-2">
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t('範本庫','Template library')} className="rounded bg-slate-900 p-1" value={scope} onChange={e=>{setScope(e.target.value);setItems(undefined);setError('');}}>
        <option value="team">{t('團隊','Team')}</option><option value="community">{t('社群','Community')}</option>
      </select>
      <button type="button" onClick={()=>update('browse')}>{t('瀏覽範本','Browse templates')}</button>{audience}
    </div>
    {preview&&<>
      <p>{t('只保留結構與公開模型設定。請重新填寫提示詞、媒體與角色。','Structure and public model settings only. Refill prompts, media and characters.')}</p>
      <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all bg-slate-950 p-2">{JSON.stringify(JSON.parse(preview),null,2)}</pre>
      <button type="button" onClick={download}>{t('下載 JSON','Download JSON')}</button>{' '}
      <button type="button" onClick={()=>update('publish')}>{t('發布至','Publish to')} {audience}</button>
    </>}
    {items?.length===0&&<p>{t('尚無範本','No templates yet')}</p>}
    {items?.map(item=>{
      const graph=importWorkflow(item.file);
      return <div key={item.id} className="flex items-center gap-2">
        <button type="button" onClick={()=>load(graph)}>{t('載入','Load')} · {item.id.slice(-6)}</button>
        <span className="truncate">{graph.nodes.length} · {graph.nodes.map(n=>displayModelText(n.data.modelId ?? n.type)).join(' → ')}</span>
        {item.mine&&<button type="button" onClick={()=>update('withdraw',item.id)}>{t('撤回','Withdraw')}</button>}
      </div>;
    })}
    {error&&<p role="alert" className="text-amber-300">{error}</p>}
  </fieldset>;
}
