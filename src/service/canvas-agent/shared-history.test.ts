import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { serializeCanvasAgentMessage } from './history';

test('history restores tool starts and elapsed time only for assistant replies', () => {
  const activity = { labels: ['get_canvas', 'get_node_detail'], startedAt: 100, finishedAt: 2100 };
  const message = { _id: new ObjectId(), canvasId: new ObjectId(), clerkUserId: 'me', createdAt: new Date(), text: '', language: 'en' as const, activity };
  assert.deepEqual(serializeCanvasAgentMessage({ ...message, role: 'assistant' }).activity, activity);
  assert.equal(serializeCanvasAgentMessage({ ...message, role: 'user' }).activity, undefined);
});

test('personal plan preview omits prompts, raw references and memory', () => {
  const dto = serializeCanvasAgentMessage({_id:new ObjectId(), canvasId:new ObjectId(), clerkUserId:'me', createdAt:new Date(), text:'', language:'en', role:'assistant', memory:{voice:'private'}, plan:{goal:'video', scenes:[{id:'s',visualDescription:'Dawn',spokenLine:'Hi',imagePrompt:'private',referenceIds:['private']}]}});
  assert.equal(dto.planPreview?.scenes[0].spokenLine,'Hi');
  assert.doesNotMatch(JSON.stringify(dto), /private/);
});
import { listCanvasAgentMessages, clearCanvasAgentMessages, readCreativeContext } from './history';

test('memory and plan lookups both exclude other canvases, collaborators and undone turns',async()=>{
 const canvasId=new ObjectId();
 const messages={findOne:async(filter:Record<string,unknown>)=>{
   assert.equal(filter.canvasId,canvasId);
   assert.equal(filter.clerkUserId,'editor');
   assert.deepEqual(filter.undone,{$ne:true});
   assert.equal(filter.role,'assistant');
   return filter.memory ? {memory:{language:'yue'}} : {plan:{goal:'reel',scenes:[]}};
 }};
 const context=await readCreativeContext('editor',canvasId,async()=>messages as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof readCreativeContext>[2]>>>);
 assert.equal(context.memory?.language,'yue');
 assert.equal(context.plan?.goal,'reel');
});
test('revoked canvas member cannot read their former canvas conversation',async()=>{
 const deps={canAccess:async()=>false,messages:async()=>assert.fail('revoked member must not query messages')};
 assert.deepEqual(await listCanvasAgentMessages('removed','64b7f0c2a1b2c3d4e5f60718',100,deps),[]);
 await clearCanvasAgentMessages('removed','64b7f0c2a1b2c3d4e5f60718',deps);
});
