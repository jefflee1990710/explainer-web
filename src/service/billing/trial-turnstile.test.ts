import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyTurnstile } from './trial-turnstile';

test('trial requires an exact host, action and successful single-use Siteverify response', async t => {
  const env = process.env;
  process.env = { ...env, TURNSTILE_SECRET_KEY: 'mock', TURNSTILE_HOSTNAMES: 'scro.io, www.scro.io' };
  t.after(() => { process.env = env; });
  const valid = { success: true, hostname: 'www.scro.io', action: 'claim_trial' };
  const replies = [valid, { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { ...valid, hostname: 'other.scro.io' }, { ...valid, action: 'signup' }, { ...valid, success: 'true' }];
  const post = t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
  const check = () => verifyTurnstile('token', '192.0.2.1');
  assert.equal(await check(), true);
  for (let i = 0; i < 4; i++) assert.equal(await check(), false);
  assert.equal(await verifyTurnstile('x'.repeat(2049), '192.0.2.1'), false);
  assert.equal(post.mock.callCount(), 5);
});
