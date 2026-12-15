// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CanvasAgentProposal} from './canvas-agent-proposal';
Object.assign(globalThis,{React});

test('review card shows application errors next to the decision controls',()=>{
  const html = renderToStaticMarkup(<CanvasAgentProposal disabled={false} isZh={false} note="The canvas changed. Request a fresh plan." applying={false} onDecision={()=>assert.fail()}
    proposal={{executionRequested:false,groups:[{changes:['+ Intro'],reorder:false}]}}/>);
  assert.match(html,/role="alert"/);
  assert.match(html,/The canvas changed\. Request a fresh plan\./);
});

test('review card shows when selected edits are being applied',()=>{
  const html = renderToStaticMarkup(<CanvasAgentProposal disabled={true} isZh={false} applying onDecision={()=>assert.fail()}
    proposal={{executionRequested:false,groups:[{changes:['+ Intro'],reorder:false}]}}/>);
  assert.match(html,/role="status"/);
  assert.match(html,/Applying/);
});

test('review card shows separate groups and decisions without executing',()=>{
  const html = renderToStaticMarkup(<CanvasAgentProposal disabled={false} isZh={false} onDecision={()=>assert.fail()}
    proposal={{executionRequested:true,groups:[{changes:['+ Intro'],reorder:false},{changes:['− Outro'],reorder:false}]}}/>);
  assert.equal(html.match(/type="checkbox"/g)?.length,2);
  for(const pattern of [/Intro/,/Outro/,/Apply selected/,/Reject all/,/quote separately/]) assert.match(html,pattern);
});
