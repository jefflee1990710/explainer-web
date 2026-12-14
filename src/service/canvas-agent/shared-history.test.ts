import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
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
