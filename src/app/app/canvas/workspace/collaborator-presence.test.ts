import assert from 'node:assert/strict';
import test from 'node:test';
import { onlineSessions } from './collaborator-presence';

test('same-account sessions agree on distinct colors even when their palette hashes collide', () => {
  const members = ['a', 'i'].map(sessionId => ({clientId:'same', connectionId:sessionId, data:{sessionId, name:'Jeff', cursor:null, updatedAt:1}}));
  const a = onlineSessions(members, 'a');
  const b = onlineSessions([...members].reverse(), 'i');
  assert.equal(a.length, 2);
  assert.notEqual(a[0].color, a[1].color);
  assert.deepEqual(a.map(p=>p.color), b.map(p=>p.color));
  assert.deepEqual(a.map(p=>p.self), [true,false]);
  assert.deepEqual(b.map(p=>p.self), [false,true]);
});
