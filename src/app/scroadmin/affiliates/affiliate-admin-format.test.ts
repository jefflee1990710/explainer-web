import assert from 'node:assert/strict';
import { test } from 'node:test';
import { money } from './affiliate-admin-format';

test('affiliate money is formatted from cents, including held-fund debits', () => {
  assert.equal(money(5000), '$50.00');
  assert.equal(money(-501), '-$5.01');
  assert.equal(money(0), '$0.00');
});
