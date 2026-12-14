'use client';
import { canvasMetrics } from './workspace/local-metrics';
import { useState } from 'react';
import type {CanvasAgentGraph} from '@/model/canvas-agent';
import {formattedScdl} from './scdl/scdl-source';
import {CanvasDownloadButton} from './canvas-download-button';
import {CanvasExportBatchControls} from './canvas-export-batch-controls';

// Export the current graph or an existing result; neither operation submits a job.
export function CanvasExportPanel({read,graph,title,isZh}:{read:()=>CanvasAgentGraph;graph:CanvasAgentGraph;title:string;isZh:boolean}) {
  const [name,setName]=useState(title),[source,setSource]=useState('scdl');
  const rows=graph.nodes.flatMap(n=>{const {outputUrl:url,outputKind:kind}=n.data;return url&&(kind==='video'||kind==='image'||kind==='audio')?[{id:n.id,url,kind,label:n.data.label||n.id}]:[];});
  const row=rows.find(r=>r.id===source);
  const filename=name.trim().replace(/[\\/:*?"<>|]/g,'-') || 'canvas';
  const button='rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-bold text-black';
  return <div className="space-y-4 p-3 text-sm text-white/85"><label className="grid gap-1">{isZh?'匯出內容':'Export source'}<select className="rounded bg-slate-900 p-2" value={row?source:'scdl'} onChange={e=>setSource(e.target.value)}><option value="scdl">SCDL XML</option>{rows.map(r=><option key={r.id} value={r.id}>{r.label} · {r.kind}</option>)}</select></label><label className="grid gap-1">{isZh?'檔名前綴':'Filename prefix'}<input className="rounded bg-slate-900 p-2" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
    {row?<CanvasDownloadButton className={button} project={filename} title={row.label} url={row.url} kind={row.kind}>{isZh?'下載媒體':'Download media'}</CanvasDownloadButton>:<button type="button" className={button} onClick={()=>{const url=URL.createObjectURL(new Blob([formattedScdl(read())],{type:'application/xml'}));const a=document.createElement('a');a.href=url;a.download=`${filename}.xml`;a.click();canvasMetrics.event('export');setTimeout(()=>URL.revokeObjectURL(url),1000);}}>{isZh?'下載 SCDL':'Download SCDL'}</button>}
    <CanvasExportBatchControls rows={rows} prefix={filename} isZh={isZh} />
  </div>;
}
