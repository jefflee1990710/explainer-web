'use client';

import { useRef, useState } from 'react';
import type { ReviewAction, ReviewPanelData } from '@/model/canvas-review';
import { listCanvasRevisionsAction } from '@/presentation/actions/canvas-history';
import { CanvasReviewComparison } from './canvas-review-comparison';
import { VideoComparisonControls } from './video-comparison-controls';
import { issueReviewLinkAction, loadReviewAction, revokeReviewLinkAction, updateReviewAction, setReviewLockAction, loadLockRevisionAction } from '@/presentation/actions/canvas-review';

const button = 'rounded-lg border border-white/15 px-2 py-1.5 hover:bg-white/10 disabled:opacity-40';
const field = 'min-w-0 rounded-lg border border-white/15 bg-[#10141c] p-1.5 text-white';

export function CanvasReviewPanel({canvasId,isZh,sharing=false}:{canvasId:string;isZh:boolean;sharing?:boolean}) {
  const t = (zh:string,en:string)=>isZh?zh:en;
  const [data,setData] = useState<ReviewPanelData>();
  const [baseline,setBaseline] = useState<ReviewPanelData>();
  const [versions,setVersions] = useState<number[]>([]);
  const [cursor,setCursor] = useState<number|null>(null);
  const [nodeId,setNode] = useState('');
  const [seconds,setSeconds] = useState('');
  const [draft,setDraft] = useState('');
  const [revoked,setRevoked] = useState(false);
  const [link,setLink] = useState('');
  const [issuedWithComments,setIssuedWithComments] = useState(false);
  const [allowComments,setAllowComments] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const nodes = data?.nodes.filter(n=>!sharing || n.asset) ?? [];
  const node = nodes.find(n=>n.id===nodeId);
  const baselineVideo = useRef<HTMLVideoElement>(null);
  const previous = baseline?.nodes.find(n=>n.id===nodeId)?.asset;
  const lock = data?.outputLocks.find(item=>item.nodeId===nodeId);
  function toggleLock() {
    if (!data || !node) return;
    void run(async()=>{
      const version = lock?.version ?? data.version;
      const revision = version===data.version ? data.revision : await loadLockRevisionAction(canvasId,version);
      const result = await setReviewLockAction(canvasId,version,revision,{nodeId,type:lock?'unlock':'lock'});
      setData({...data,...(version===data.version?result.review:{}),outputLocks:result.outputLocks});
    });
  }
  const label = {publish:t('已標記發布','Marked published'),draft:t('草稿','Draft'),pending:t('待審閱','Pending'),changes:t('需修改','Changes requested'),approved:t('已核准','Approved')};
  async function run(work:()=>Promise<void>) {
    if (busy) return;
    setBusy(true); setError(false); setRevoked(false);
    try { await work(); } catch { setError(true); } finally { setBusy(false); }
  }
  function selectNode(id:string) { setNode(id); setSeconds(''); setLink(''); setAllowComments(false); }
  async function load(version?:number) {
    if (!version) {
      const page = await listCanvasRevisionsAction(canvasId);
      setVersions([...new Set([page.currentVersion,...page.revisions.map(r=>r.version)])]);
      setCursor(page.nextBefore);
      version = page.currentVersion;
    }
    const result = await loadReviewAction(canvasId,version);
    setBaseline(undefined); setData(result); selectNode(result.nodes.find(n=>!sharing || n.asset)?.id ?? ''); setDraft('');
  }
  function send(action:ReviewAction) {
    if (!data) return;
    void run(async()=>{
      const next = await updateReviewAction(canvasId,data.version,data.revision,action);
      setData({...data,...next});
      if (action.type==='comment') { setDraft(''); setSeconds(''); }
    });
  }
  return <details className="max-h-[55%] shrink-0 overflow-auto border-y border-white/10 p-3 text-xs text-white/80" onToggle={e=>{if(e.currentTarget.open && !data) void run(()=>load());}}>
    <summary className="cursor-pointer font-semibold text-[#c6f24b]">{sharing?t('客戶審閱連結','Client review link'):t('版本審閱','Version review')}</summary>
    <fieldset disabled={busy} className="mt-2 min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {data && <><select aria-label={t('版本','Version')} className={field} value={data.version} onChange={e=>{const v=Number(e.target.value);void run(()=>load(v));}}>{versions.map(v=><option key={v} value={v}>v{v}</option>)}</select>
        <span>{label[data.status]}{data.status==='approved' && (data.published?t(' · 已發布',' · Published'):t(' · 尚未發布',' · Unpublished'))}</span>
        {!sharing && <button type="button" className={button} onClick={()=>void run(async()=>setData(await loadReviewAction(canvasId,data.version)))}>{t('更新此版本留言','Refresh feedback')}</button>}
        {!sharing && data.owner && data.status==='approved' && !data.published && <button type="button" className={button} onClick={()=>send({type:'publish'})}>{t('標記此版本已發布','Mark version published')}</button>}</>}
        {cursor && <button type="button" className={button} onClick={()=>void run(async()=>{
          const page=await listCanvasRevisionsAction(canvasId,cursor);
          setVersions([...new Set([...versions,...page.revisions.map(r=>r.version)])]);setCursor(page.nextBefore);
        })}>{t('更早版本','Older')}</button>}
        <button type="button" className={button} onClick={()=>void run(()=>load())}>{t('載入最新版本','Load latest')}</button>
      </div>
      {busy && <p role="status">{t('處理中…','Working…')}</p>}
      {error && <p role="alert" className="text-rose-300">{t('操作失敗，請檢查時間點或重新載入版本。','Check the timestamp or reload the version and retry.')}</p>}
      {data && nodes.length>0 && <select aria-label={t('節點','Node')} className={`${field} w-full`} value={nodeId} onChange={e=>selectNode(e.target.value)}>{nodes.map(n=><option key={n.id} value={n.id}>{n.label} · {n.id}</option>)}</select>}
      {!sharing && data && node && <>
        <label className="flex items-center gap-2">{t('比較版本','Compare with')}
          <select className={field} value={baseline?.version ?? ''} onChange={e=>{
            const version=Number(e.target.value);
            setBaseline(undefined);
            if(version) void run(async()=>setBaseline(await loadReviewAction(canvasId,version)));
          }}>
            <option value="">{t('不比較','Off')}</option>
            {versions.filter(v=>v!==data.version).map(v=><option key={v} value={v}>v{v}</option>)}
          </select>
        </label>
        {lock && <p>{t('目前輸出已鎖定於','Live output locked to')} v{lock.version}</p>}
        {data.owner && (lock || (data.status==='approved' && data.lockableIds.includes(node.id))) &&
          <button type="button" className={button} onClick={toggleLock}>{lock?t('解鎖目前輸出','Unlock live output'):t('鎖定已核准輸出','Lock approved output')}</button>}
      </>}
      <div className={baseline?'grid grid-cols-2 gap-2':''}>
      <div className="min-w-0">
      {baseline && data && <p>v{data.version} · {label[data.status]} · {node?.label}</p>}
      {baseline && !node?.asset && <p>{t('無可用預覽','No preview available')}</p>}
      {node?.asset && (node.asset.kind==='video' ? <video key={node.id + node.asset.url} ref={video} onLoadedMetadata={e=>{if(seconds) e.currentTarget.currentTime=Number(seconds);}} controls playsInline src={node.asset.url} className="max-h-40 w-full"/> :
        // eslint-disable-next-line @next/next/no-img-element -- Review the original Blob asset.
        <img src={node.asset.url} alt={node.label} className="max-h-40 w-full object-contain"/>)}
      </div>
      {baseline && <CanvasReviewComparison baseline={baseline} nodeId={nodeId} isZh={isZh} videoRef={baselineVideo}/>}
      </div>
      {node?.asset?.kind==='video' && previous?.kind==='video' && <VideoComparisonControls
        key={JSON.stringify([nodeId,node.asset.url,previous.url,baseline?.version])} left={video} right={baselineVideo} isZh={isZh}/>}
      {sharing ? <>
        <p>{t('只分享所選公開 Blob 圖片或影片及此版本的審批狀態。新連結取代舊連結，7 天後到期。撤銷無法收回已複製的媒體網址。','Shares one public Blob output and version status. Replaces the prior link for this canvas and expires in 7 days. Copied media URLs remain accessible.')}</p>
        {data && !node && <p>{t('此版本沒有可分享的輸出。','No eligible output for this version.')}</p>}
        {data?.owner && node && <label className="flex items-center gap-2"><input type="checkbox" checked={allowComments} onChange={e=>{setAllowComments(e.target.checked);setLink('');}}/>
          {t('允許持有新連結的人以暱稱留言（建立後生效）','Allow anyone with the new link to comment using a nickname')}</label>}
        <div className="flex gap-2"><button type="button" className={button} disabled={!node || !data?.owner} onClick={()=>void run(async()=>{
          if (data && node) {
            setLink(`${location.origin}/review#${await issueReviewLinkAction(canvasId,data.version,node.id,allowComments)}`);
            setIssuedWithComments(allowComments);
            setAllowComments(false);
          }
        })}>{t('建立或取代連結','Create or replace link')}</button>
        <button type="button" className={button} onClick={()=>void run(async()=>{await revokeReviewLinkAction(canvasId);setLink('');setRevoked(true);})}>{t('撤銷連結','Revoke link')}</button></div>
        {revoked && <p role="status">{t('已撤銷連結','Link revoked')}</p>}
        {link && <p role="status">{issuedWithComments?t('此連結允許留言','Comments enabled for this link'):t('此連結為唯讀','Read-only link')}</p>}
        {link && <input readOnly aria-label={t('複製連結','Copy link')} className={`${field} w-full`} value={link} onFocus={e=>e.target.select()}/>}
      </> : data && <>
        {data.events.map((event,i)=><p key={i} className="break-words border-l border-white/15 pl-2">{event.client && <span className="text-[#c6f24b]">{t('客戶（暱稱）','Client (nickname)')} · </span>}<strong><bdi>{event.name}</bdi></strong> · {new Date(event.at).toLocaleString()}<br/>
          {event.type==='comment'?<><button type="button" className="text-[#c6f24b]" onClick={()=>{
            selectNode(event.nodeId);
            if(event.seconds!==undefined){setSeconds(String(event.seconds)); if(nodeId===event.nodeId && video.current) video.current.currentTime=event.seconds;}
          }}>{nodes.find(n=>n.id===event.nodeId)?.label ?? event.nodeId} {event.seconds!==undefined && `${event.seconds}s`}</button> {event.text}</>:'nodeId' in event ? <span>{event.type==='lock'?t('鎖定輸出','Locked output'):t('解鎖輸出','Unlocked output')} · {event.nodeId}</span> : label[event.type]}</p>)}
        {node && <form className="space-y-2" onSubmit={e=>{e.preventDefault();send({type:'comment',nodeId,text:draft,...(node.video && seconds!==''?{seconds:Number(seconds)}:{})});}}>
          {node.video && <div className="flex gap-2"><input className={`${field} flex-1`} type="number" min={0} step="any" max={86400} placeholder={t('秒數（選填）','Seconds (optional)')} value={seconds} onChange={e=>setSeconds(e.target.value)}/>{node.asset && <button type="button" className={button} onClick={()=>setSeconds((video.current?.currentTime ?? 0).toFixed(2))}>{t('目前時間','Playhead')}</button>}</div>}
          <div className="flex gap-2"><input className={`${field} flex-1`} value={draft} maxLength={1500} placeholder={t('節點留言','Node comment')} onChange={e=>setDraft(e.target.value)}/><button disabled={!draft.trim()} className={button}>{t('留言','Comment')}</button></div>
        </form>}
        {(data.status==='draft'||data.status==='changes') && <button type="button" className={button} onClick={()=>send({type:'pending'})}>{t('提交版本審閱','Submit version')}</button>}
        {data.owner && data.status==='pending' && <div className="flex gap-2"><button type="button" className={button} onClick={()=>send({type:'approved'})}>{t('核准版本','Approve version')}</button><button type="button" className={button} onClick={()=>send({type:'changes'})}>{t('要求修改','Request changes')}</button></div>}
      </>}
    </fieldset>
  </details>;
}
