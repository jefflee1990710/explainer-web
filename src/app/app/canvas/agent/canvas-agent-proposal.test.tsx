// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CanvasAgentProposal} from './canvas-agent-proposal';
Object.assign(globalThis,{React});

test('review card shows separate groups and decisions without executing',()=>{
  const html = renderToStaticMarkup(<CanvasAgentProposal disabled={false} isZh={false} onDecision={()=>assert.fail()}
    proposal={{executionRequested:true,groups:[{changes:['+ Intro'],reorder:false},{changes:['− Outro'],reorder:false}]}}/>);
  assert.equal(html.match(/type="checkbox"/g)?.length,2);
  for(const pattern of [/Intro/,/Outro/,/Apply selected/,/Reject all/,/quote separately/]) assert.match(html,pattern);
});
