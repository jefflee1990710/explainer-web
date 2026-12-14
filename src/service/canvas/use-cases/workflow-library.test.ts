import test from 'node:test';
import assert from 'node:assert/strict';
import { libraryScope } from './workflow-library';

test('team access depends on current membership and never falls back to community', async()=>{
  const id='abcdabcdabcdabcdabcdabcd';
  assert.equal(await libraryScope('team',id,'member',async (canvas,user)=>canvas===id&&user==='member'),id);
  await assert.rejects(libraryScope('team',id,'removed',async()=>false));
  await assert.rejects(libraryScope('team','','removed',async()=>true));
  await assert.rejects(libraryScope('invalid',id,'member',async()=>true));
  assert.equal(await libraryScope('community',id,'member',async()=>false),'community');
});
