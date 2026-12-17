import React from 'react';
import type { ReviewPanelData } from '@/model/canvas-review';

// Compare the same node, even if it moved or was renamed between versions.
export function CanvasReviewComparison({baseline,nodeId,isZh,videoRef}:{
  videoRef?: React.Ref<HTMLVideoElement>;
  baseline:Pick<ReviewPanelData,'version'|'nodes'|'status'>;nodeId:string;isZh:boolean;
}) {
  const node = baseline.nodes.find(n=>n.id===nodeId);
  const status = {draft:'草稿',pending:'待審閱',approved:'已核准',changes:'需修改'};
  return <figure className="min-w-0 space-y-1">
    <figcaption className="break-words">v{baseline.version} · {isZh?status[baseline.status]:baseline.status} · {node?.label}</figcaption>
    {!node ? <p>{isZh?'此版本沒有此節點':'Node absent in this version'}</p> : !node.asset ?
      <p>{isZh?'無可用預覽':'No preview available'}</p> : node.asset.kind==='video' ?
      <video ref={videoRef} controls playsInline preload="metadata" src={node.asset.url} className="max-h-40 w-full"/> :
      // eslint-disable-next-line @next/next/no-img-element -- Same public Blob output as the selected review.
      <img src={node.asset.url} alt={node.label} className="max-h-40 w-full object-contain"/>}
  </figure>;
}
