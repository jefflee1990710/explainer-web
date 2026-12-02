import assert from 'node:assert/strict';
import test from 'node:test';
import { listCanvasAgentMessages, clearCanvasAgentMessages } from './history';
test('revoked canvas member cannot read their former canvas conversation',async()=>{
 const deps={canAccess:async()=>false,messages:async()=>assert.fail('revoked member must not query messages')};
 assert.deepEqual(await listCanvasAgentMessages('removed','64b7f0c2a1b2c3d4e5f60718',100,deps),[]);
 await clearCanvasAgentMessages('removed','64b7f0c2a1b2c3d4e5f60718',deps);
});
