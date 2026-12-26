import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeWindow, publicPost } from './rules';

test('preview without terms; entries close exactly at day 30', () => {
  const start = '2027-01-01T00:00:00Z';
  assert.equal(challengeWindow(start, ''), null);
  assert.equal(challengeWindow(start, 'rules', Date.parse(start))?.open, true);
  assert.equal(challengeWindow(start, 'rules', Date.parse(start) + 30 * 86400000)?.open, false);
});
test('canonical X post links only', () => {
  assert.equal(publicPost('https://twitter.com/name/status/123?s=20')?.url, 'https://x.com/name/status/123');
  assert.equal(publicPost('https://x.com.example/name/status/123'), null);
  assert.equal(publicPost('https://x.com/name'), null);
});
