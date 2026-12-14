'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {CanvasAgentGraph} from '@/model/canvas-agent';
import type {CanvasModelSpec} from '@/service/canvas/catalog/model-catalog';
import {restoreLocalState} from '@/service/canvas/core/scdl/local-state';
import {decodeScdl,encodeScdl} from '@/service/canvas/core/scdl/codec';
import {validateScdlGraph} from '@/service/canvas/core/scdl/validate';
import {formattedScdl} from './scdl-source';
import {WorkflowPanel} from './workflow-panel';
import {ScdlSourceInput} from './scdl-source-input';
type Props={drawerOpen?:boolean;graph:CanvasAgentGraph;read:()=>CanvasAgentGraph;apply:(before:CanvasAgentGraph,after:CanvasAgentGraph)=>void;models:CanvasModelSpec[];isZh:boolean;busy:boolean};
// Keep invalid text local; a new canvas mounts a fresh editor keyed by project id.
export function ScdlEditorPanel({graph,read,apply,models,isZh,busy,drawerOpen}:Props){
 const [localOpen,setOpen]=useState(false),[draft,setDraft]=useState<{text:string;base:string}|null>(null),[error,setError]=useState('');
 const open=drawerOpen??localOpen;
 const {nodes,edges,groups}=graph;
 const current=useMemo(()=>open?encodeScdl({nodes,edges,groups}):'',[open,nodes,edges,groups]);
 const source=useMemo(()=>open?formattedScdl({nodes,edges,groups}):'',[open,nodes,edges,groups]);
 const [notice,setNotice]=useState('');
 function check(format:boolean){try{const candidate=decodeScdl(draft?.text??source);validateScdlGraph(candidate,models,read());if(format&&draft)setDraft({...draft,text:formattedScdl(candidate)});setError('');setNotice(isZh?'SCDL 驗證通過':'SCDL validated');}catch(e){setNotice('');setError(e instanceof Error?e.message:String(e))}}
 const conflict=!!draft&&draft.base!==current;
 const callbacks=useRef({read,apply});useEffect(()=>{callbacks.current={read,apply}},[read,apply]);
 useEffect(()=>{if(!open||!draft||conflict||busy)return;const timer=setTimeout(async()=>{try{const next=decodeScdl(draft.text);const live=callbacks.current.read();validateScdlGraph(next,models,live);if(encodeScdl(live)!==draft.base)throw Error(isZh?'畫布已變更，請重新核對草稿。':'Canvas changed; review the draft.');if(encodeScdl(next)!==draft.base){const existing=new Map(live.nodes.map(n=>[n.id,n]));next.nodes=next.nodes.map(n=>restoreLocalState(existing.get(n.id),n));await callbacks.current.apply(live,next)}setDraft(latest=>latest===draft?null:latest);setError('');}catch(e){setError(e instanceof Error?e.message:String(e))}},650);return()=>clearTimeout(timer)},[open,draft,conflict,busy,models,isZh]);
 return <section className="shrink-0 border-t border-slate-700 bg-[#12161f] px-3 py-1 text-xs text-slate-200"><button hidden={drawerOpen!==undefined} type="button" aria-expanded={open} onClick={()=>setOpen(!open)} className="py-1 font-semibold">{open?'▾':'▸'} SCDL · Scro Canvas Description Language</button>{open&&<><a href="/schemas/scdl-v1.xsd" download className="ml-3 underline">XSD</a><button type="button" className="ml-3" onClick={()=>check(true)}>{isZh?'自動排版':'Auto format'}</button><button type="button" className="ml-3" onClick={()=>check(false)}>{isZh?'驗證':'Validate'}</button><WorkflowPanel graph={graph} read={read} apply={apply} models={models} isZh={isZh} disabled={busy||!!draft}/><ScdlSourceInput text={draft?.text??source} onChange={text=>{setDraft({base:draft?.base??current,text});setError('');setNotice('')}}/>{notice&&!error&&!conflict&&<p role="status" className="text-emerald-300">{notice}</p>}{(error||conflict||busy)&&<p role="alert" className="text-amber-300">{conflict?(isZh?'畫布已更新，草稿尚未套用。':'Canvas changed. Draft not applied.'):busy?(isZh?'工作進行中，暫停套用。':'Canvas busy; edits paused.'):error}</p>}{draft&&<button onClick={()=>{setDraft(null);setError('')}}>{isZh?'還原為畫布版本':'Restore canvas version'}</button>}{conflict&&<button className="ml-4" onClick={()=>setDraft(draft?{...draft,base:current}:null)}>{isZh?'確認以草稿取代目前畫布':'Use draft over current canvas'}</button>}</>}</section>;
}
