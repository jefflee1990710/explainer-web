import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDeferredAssets } from './merge-deferred-assets';

test('preserves local additions and older references without duplicating fetched options', () => {
  const empty = { characters: [], outfits: [], products: [], recentOutputs: [] };
  const local = [{ id: '1', name: 'new' }, { id: '2', name: 'old' }];
  const fetched = [{ id: '1', name: 'stale' }, { id: '3', name: 'other' }];
  const result = mergeDeferredAssets({ ...empty, characterOptions: local }, { ...empty, characterOptions: fetched });
  assert.deepEqual(result.characterOptions, [...local, fetched[1]]);
});
