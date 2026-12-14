'use client';

import { useEffect, useRef, useState } from 'react';
import type { ClientReview } from '@/model/canvas-review';
import { commentClientReviewAction, viewClientReviewAction } from '@/presentation/actions/canvas-review';
import { ClientReviewComment } from './client-review-comment';

export function ClientReviewViewer() {
  const video = useRef<HTMLVideoElement>(null);
  const [loaded,setLoaded] = useState<{review:ClientReview;token:string}|null>();
  useEffect(()=>{
    // Keep the capability out of referrers and bind each form to its loaded token.
    let sequence = 0;
    const load = () => {
      const request = ++sequence;
      const token = location.hash.slice(1);
      setLoaded(undefined);
      void viewClientReviewAction(token).catch(()=>null).then(review=>{
        if (request===sequence) setLoaded(review ? {review,token} : null);
      });
    };
    load();
    window.addEventListener('hashchange',load);
    return ()=>{ sequence++; window.removeEventListener('hashchange',load); };
  },[]);
  if (!loaded) return <p role="status">{loaded===undefined?'Loading…':'Review unavailable or expired. / 連結已失效或到期。'}</p>;
  const {review,token} = loaded;
  const status = {draft:'Draft · 草稿',pending:'Pending · 待審閱',approved:'Approved · 已核准',changes:'Changes requested · 需修改'};
  return <section className="w-full max-w-4xl space-y-4">
    <h1>Scro · v{review.version} · {status[review.status]}
      {review.status==='approved' && (review.published?' · Published · 已發布':' · Unpublished · 尚未發布')}</h1>
    {review.kind==='video' ? <video ref={video} controls playsInline src={review.url} className="max-h-[80vh] w-full"/> :
      // eslint-disable-next-line @next/next/no-img-element -- Show the selected public Blob directly.
      <img alt="Review preview" src={review.url} className="max-h-[80vh] w-full object-contain"/>}
    {review.allowComments && <ClientReviewComment key={token} video={review.kind==='video'?video:undefined} send={input=>commentClientReviewAction(token,input)}/>}
  </section>;
}
