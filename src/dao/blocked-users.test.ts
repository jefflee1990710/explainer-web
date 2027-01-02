import assert from 'node:assert/strict';
import test from 'node:test';
import { isEmailOrUidBlocked } from './blocked-users';

test('block both email domains before any account exists', async () => {
  for (const email of [' user@MAILINATOR.com ', 'user+tag@guerrillamailblock.com']) {
    assert.equal((await isEmailOrUidBlocked(email)).blocked, true);
  }
});
