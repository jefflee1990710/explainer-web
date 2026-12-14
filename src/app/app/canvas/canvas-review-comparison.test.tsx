/* eslint-disable @typescript-eslint/no-restricted-imports -- Node-only React static rendering test. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasReviewComparison } from './canvas-review-comparison';

const target = {id:'clip',label:'Clip',video:true,asset:{kind:'video' as const,url:'https://example.com/clip.mp4'}};
const baseline = {version:2,status:'pending' as const,nodes:[{...target,id:'different',asset:null},target]};

test('compare matches stable node ids across revisions and handles absent nodes',()=>{
  const render = (id:string)=>renderToStaticMarkup(<CanvasReviewComparison baseline={baseline} nodeId={id} isZh={false}/>);
  assert.match(render('clip'),/clip.mp4/);
  assert.match(render('clip'),/v2/);
  assert.match(render('different'),/No preview/);
  assert.match(render('missing'),/Node absent/);
  assert.doesNotMatch(render('missing'),/clip.mp4/);
});
