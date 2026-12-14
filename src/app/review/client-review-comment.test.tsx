import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClientReviewComment } from './client-review-comment';

test('only video feedback offers a playhead and optional time code',()=>{
  const render = (video:boolean)=>renderToStaticMarkup(<ClientReviewComment send={async()=>true} video={video?{current:null}:undefined}/>);
  assert.match(render(true),/Use playhead/);
  assert.match(render(true),/Nickname/);
  assert.doesNotMatch(render(false),/playhead|Seconds/);
});
