'use client';
import { useState } from 'react';
import type { CanvasAgentGraph as Graph } from '@/model/canvas-agent';
import type { CanvasModelSpec } from '@/service/canvas/catalog/model-catalog';
import { captureWorkflow, expandWorkflow, importWorkflow, portableWorkflow, variableTypes } from '@/service/canvas/core/scdl/workflows';
import { WorkflowLibrary } from './workflow-library';
import { WorkflowPersonal } from './workflow-personal';
import { WorkflowInputs } from './workflow-inputs';
import { previewWorkflow, workflowCsv } from '@/service/canvas/core/scdl/workflows-preview';

type Props={graph:Graph;read:()=>Graph;apply:(before:Graph,after:Graph)=>void;models:CanvasModelSpec[];isZh:boolean;disabled:boolean};
export function WorkflowPanel({graph,read,apply,models,isZh,disabled}:Props) {
  const [open,setOpen]=useState(false);
  const [group,setGroup]=useState('');
  const [template,setTemplate]=useState<Graph>();
  const [csv,setCsv]=useState('');
  const [batch,setBatch]=useState(false);
  const [values,setValues]=useState(new Map<string,string>());
  const types=template?variableTypes(template):new Map<string,string>();
  const input=batch?csv:workflowCsv([...types.keys()],[values]);
  let plan:ReturnType<typeof previewWorkflow>|undefined;
  let warning='';
  try { if(template)plan=previewWorkflow(template,input,models); }
  catch(error){warning=error instanceof Error?error.message:String(error);}
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState(false);
  const [preview,setPreview]=useState('');
  const t=(zh:string,en:string)=>isZh?zh:en;
  async function attempt(fn:()=>void|Promise<void>) {
    setMessage('');setPending(true);
    try {await fn();} catch(error){setMessage(error instanceof Error?error.message:String(error));}
    finally {setPending(false);}
  }
  function load(g:Graph) {
    const names=[...variableTypes(g).keys()];
    setCsv(names.length?names.join(',')+'\n':'');
    setValues(new Map());setBatch(false);
    setTemplate(g);setPreview('');setMessage('');
  }
  function summary(info:ReturnType<typeof previewWorkflow>['batch']) {
    return `${info.copies} ${t('份','copies')} · ${info.nodes} ${t('個節點','nodes')} · ${t('執行時已知估算','Known run estimate')} $${info.usd.toFixed(4)} USD · ${info.unknown} ${t('項費用未定','unknown costs')}`;
  }
  // Consume the sample only after a successful append, leaving the rest for review.
  async function append(sample=false) {
    if(!template || disabled || !plan)return;
    const base=read();
    const next=expandWorkflow(base,template,sample?plan.first:input,models);
    await apply(base,next);
    if(sample)setCsv(plan.remaining);
    setMessage(t('已新增節點','Nodes added')+` · ${next.nodes.length-base.nodes.length}`);
  }
  return <>
    <button type="button" className="ml-3 text-sky-300" aria-expanded={open} onClick={()=>setOpen(!open)}>{t('工作流程','Workflows')}</button>
    {open&&<fieldset disabled={pending} className="my-2 max-h-[35vh] min-w-0 space-y-2 overflow-auto rounded border border-slate-700 p-2 [&_button]:rounded [&_button]:bg-slate-700 [&_button]:px-2 [&_button]:py-1 [&_button:disabled]:opacity-50">
      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded bg-slate-900 p-1" aria-label={t('擷取來源','Capture source')} value={group} onChange={e=>setGroup(e.target.value)}>
          <option value="">{t('整個畫布','Whole canvas')}</option>
          {graph.groups?.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}
        </select>
        <button type="button" disabled={disabled} onClick={()=>attempt(()=>load(captureWorkflow(read(),group)))}>{t('擷取','Capture')}</button>
        <label>{t('匯入匿名 JSON','Import anonymous JSON')} <input type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';
          if(file)void attempt(async()=>{if(file.size>250000)throw Error('File exceeds 250 KB');load(importWorkflow(await file.text()));});
        }}/></label>
      </div>
      <p className="text-slate-400">{t('在提示詞或標籤加入變數，再擷取。','Add variables to prompts or labels before capture.')} {'{{name:string}} {{price:number}} {{active:boolean}}'}</p>
      <WorkflowPersonal isZh={isZh} template={template} load={load} attempt={attempt}/>
      {template&&<>
        {types.size>0&&<label><input type="checkbox" checked={batch} onChange={e=>setBatch(e.target.checked)}/> {t('批次 CSV','Batch CSV')}</label>}
        {!batch&&types.size>0&&<WorkflowInputs types={types} values={values} change={setValues}/>}
        {batch&&<label>{t('每列新增一份副本，最多 100 列','One copy per row, up to 100 rows')} CSV
          <textarea className="block w-full bg-slate-950 p-2 font-mono" rows={3} value={csv} onChange={e=>setCsv(e.target.value)}/>
          <input type="file" accept=".csv" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void attempt(async()=>{if(file.size>250000)throw Error('CSV exceeds 250 KB');setCsv(await file.text());});}}/>
        </label>}
        {warning&&<p role="alert">{warning}</p>}
        {plan&&<p>{summary(plan.batch)}</p>}
        <p className="text-sky-300">{t('僅新增節點，不會自動執行或扣款。','Adds nodes only. No automatic runs or charges.')}</p>
        {plan?.remaining&&<div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={disabled} onClick={()=>attempt(()=>append(true))}>{t('先追加第一列','Append sample first')}</button>
          {summary(plan.sample)}
        </div>}
        <div className="flex gap-2">
          <button type="button" disabled={disabled||!plan} onClick={()=>attempt(()=>append())}>{t('追加至畫布','Append to canvas')}</button>
          <button type="button" onClick={()=>attempt(()=>{const file=JSON.stringify(portableWorkflow(template));importWorkflow(file);setPreview(file);})}>{t('預覽匿名匯出與分享','Preview anonymous export & sharing')}</button>
        </div>
      </>}
      <WorkflowLibrary isZh={isZh} preview={preview} load={load}/>
      {message&&<p role="status" className="text-amber-300">{message}</p>}
    </fieldset>}
  </>;
}
