'use client';
import { useState } from 'react';
import type { CanvasAgentGraph as Graph } from '@/model/canvas-agent';
import { decodeScdl, encodeScdl } from '@/service/canvas/core/scdl/codec';
import { retainedVersions } from '@/service/canvas/core/scdl/workflows-personal';

type Props={isZh:boolean;template?:Graph;load:(graph:Graph)=>void;attempt:(fn:()=>Promise<void>)=>Promise<void>};
export function WorkflowPersonal({isZh,template,load,attempt}:Props) {
  const [name,setName]=useState('');
  const [items,setItems]=useState<{name:string;version:number}[]>();
  const [selection,setSelection]=useState('');
  const [notice,setNotice]=useState('');
  const t=(zh:string,en:string)=>isZh?zh:en;
  const versions=items?.flatMap(item=>Array.from({length:Math.min(item.version,retainedVersions)},(_,i)=>({name:item.name,version:item.version-i})));
  const chosen=versions?.find(v=>JSON.stringify(v)===selection);
  function update(action:'save'|'list'|'load'|'delete') {
    if(action==='delete' && !window.confirm(`${t('刪除所有版本？','Delete all versions?')} ${chosen?.name}`))return;
    setNotice('');
    void attempt(async()=>{
      const api=await import('@/presentation/actions/canvas-personal-workflows');
      if(action==='load' && chosen){
        load(decodeScdl(await api.loadPersonalWorkflow(chosen.name,chosen.version)));
        setName(chosen.name);setNotice(`${t('已載入','Loaded')} ${chosen.name} v${chosen.version}`);return;
      }
      if(action==='delete' && chosen) await api.deletePersonalWorkflow(chosen.name);
      if(action==='save' && template){
        const version=await api.savePersonalWorkflow(name,encodeScdl(template));
        setNotice(`${t('已儲存','Saved')} ${name.trim()} v${version}`);
      }
      setItems(await api.listPersonalWorkflows());setSelection('');
    });
  }
  return <div className="flex flex-wrap items-center gap-2 border-b border-slate-700 pb-2">
    <button type="button" onClick={()=>update('list')}>{t('我的範本','My templates')}</button>
    {items?.length===0&&t('尚無範本','No templates yet')}
    {!!items?.length&&<>
      <select aria-label={t('個人範本版本','Personal template version')} className="max-w-60 bg-slate-900 p-1" value={selection} onChange={e=>setSelection(e.target.value)}>
        <option value="">{t('選擇版本','Select version')}</option>
        {versions?.map(v=><option key={JSON.stringify(v)} value={JSON.stringify(v)}>{v.name} · v{v.version}</option>)}
      </select>
      <button type="button" disabled={!chosen} onClick={()=>update('load')}>{t('載入版本','Load version')}</button>
      <button type="button" disabled={!chosen} onClick={()=>update('delete')}>{t('刪除所有版本','Delete all versions')}</button>
    </>}
    {template&&<>
      <input className="bg-slate-950 p-1" maxLength={80} aria-label={t('範本名稱','Template name')} placeholder={t('範本名稱','Template name')} value={name} onChange={e=>setName(e.target.value)}/>
      <button type="button" disabled={!name.trim()} onClick={()=>update('save')}>{t('儲存個人版本','Save private version')}</button>
      <span className="text-slate-400">{t('同名保留最近 10 版，包含提示詞及媒體連結，不含輸入值。','Keeps the latest 10 versions per name, including prompts and media links. Input values excluded.')}</span>
    </>}
    {notice&&<span role="status">{notice}</span>}
  </div>;
}
