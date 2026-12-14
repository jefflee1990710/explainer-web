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

test('history shares canvas cards and geometry with isolated read-only actions', () => {
 const preview = source('./canvas-history-preview-canvas.tsx');
 assert.match(source('./canvas-workspace.tsx'), /CANVAS_NODE_TYPES as NODE_TYPES/);
 assert.match(preview, /<ReactFlowProvider>/);
 assert.doesNotMatch(preview, /<div inert data-testid/);
 assert.match(preview, /nodeTypes=\{HISTORY_NODE_TYPES\}/);
 assert.match(preview, /toFlowEdges\(edges, nodes, STATIC_CANVAS_MODELS\)/);
 assert.match(preview, /buildGroupFrames\(groups, flowNodes\)/);
 for (const setting of ['inert', 'readOnly: true', 'nodesDraggable={false}', 'nodesConnectable={false}', 'deleteKeyCode={null}']) assert.ok(preview.includes(setting), setting);
 assert.doesNotMatch(preview, /<svg|<line|presentation\/actions/);
 const upload = source('./nodes/media-upload-placeholder.tsx');
 assert.match(upload, /readOnly \? undefined : peekUploadPreviewUrl/);
 assert.match(upload, /if \(readOnly\) return;/);
});
