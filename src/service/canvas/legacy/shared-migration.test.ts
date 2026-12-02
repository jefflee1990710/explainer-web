import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { ensureSettingsNodes } from './explainer-settings-migrate';
// Opening a shared legacy graph must never query the owner's private backing videos.
test('shared legacy canvas does not read private backing records on open', async()=>{
 const p={_id:new ObjectId(),clerkUserId:'owner',editorUserIds:['editor'],title:'Shared',nodes:[{id:'exp-frame-1',type:'model',position:{x:0,y:0},data:{}}],edges:[],groups:[{id:'exp-abcdef',kind:'explainer',title:'Old',color:'lime',memberIds:['exp-frame-1']}],viewport:{x:0,y:0,zoom:1},createdAt:new Date(),updatedAt:new Date()} as CanvasProject;
 assert.equal(await ensureSettingsNodes(p),p);
});
