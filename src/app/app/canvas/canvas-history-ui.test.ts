import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source=(name:string)=>readFileSync(new URL(name,import.meta.url),'utf8');
test('history is a fourth exclusive accessible drawer with lazy details and paging',()=>{
 assert.match(source('./canvas-right-rail.tsx'), /\['history', History/);
 const panel=source('./canvas-history-panel.tsx');
 for(const text of ['aria-expanded','getCanvasRevisionAction','nextBefore','Escape','role="alert"','aria-busy']) assert.ok(panel.includes(text),text);
 assert.match(source('./canvas-workspace.tsx'), /drawer==='history'/);
});
