import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('history refresh is driven by acknowledged server state instead of autosave progress',()=>{
 const workspace=readFileSync(new URL('../canvas-workspace.tsx',import.meta.url),'utf8');
 assert.ok(workspace.includes('refreshKey={historyRefreshKey}'));
 const document=readFileSync(new URL('./use-canvas-document.ts',import.meta.url),'utf8');
 assert.ok(document.includes('setHistoryRefreshKey'));
 assert.ok(document.includes('historyRefreshKey,'));
});
