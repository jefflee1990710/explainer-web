import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptScdl, decryptScdl } from './scdl-file';

test('SCDL files round trip, hide text and reject modified or unencrypted input', () => {
  const xml = '<scro-canvas>私人畫布</scro-canvas>';
  const key = 'ab'.repeat(32);
  const file = encryptScdl(xml, key);
  assert.equal(decryptScdl(file, key), xml);
  assert.equal(file.includes('私人畫布'), false);
  assert.notDeepEqual(file, encryptScdl(xml, key));
  assert.throws(() => decryptScdl(file, 'cd'.repeat(32)));
  assert.throws(() => decryptScdl(Buffer.from(xml), key));
  assert.throws(() => encryptScdl(xml, ''));
  file[file.length - 1] ^= 1;
  assert.throws(() => decryptScdl(file, key));
});
