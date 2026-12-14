import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source=(name:string)=>readFileSync(new URL(name,import.meta.url),'utf8');
test('history opens a version canvas and applies it after two confirms',()=>{
 assert.match(source('./canvas-right-rail.tsx'), /\['history', History/);
 const panel=source('./canvas-history-panel.tsx');
 const dialog=source('./canvas-history-preview-dialog.tsx');
 const confirm=source('./canvas-history-apply-confirm.tsx');
 for(const text of ['nextBefore','Escape','role="alert"','aria-busy']) assert.ok(panel.includes(text)||dialog.includes(text),text);
 assert.match(dialog, /previewCanvasRevisionAction/);
 assert.match(confirm, /Confirm apply/);
 assert.match(confirm, /確認套用/);
 assert.doesNotMatch(panel, /變更前/);
 assert.doesNotMatch(panel, /getCanvasRevisionAction/);
 assert.match(source('./canvas-workspace.tsx'), /drawer==='history'/);
 assert.match(source('./canvas-workspace.tsx'), /restoreHistoryVersion/);
});
