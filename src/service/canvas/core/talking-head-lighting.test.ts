import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTalkingHeadLighting, parseTalkingHeadLighting } from './talking-head-lighting';

test('parseTalkingHeadLighting reads direction, intensity and color', () => {
  const lighting = parseTalkingHeadLighting(JSON.stringify({
    keyDirection: 'upper left',
    intensity: 'bright hard daylight',
    color: 'cool blue sky with white snow bounce',
    shadows: 'short shadows to the lower right',
  }));
  assert.equal(lighting.keyDirection, 'upper left');
  assert.match(formatTalkingHeadLighting(lighting), /upper left/);
  assert.match(formatTalkingHeadLighting(lighting), /cool blue sky/);
});

test('parseTalkingHeadLighting rejects incomplete analysis', () => {
  assert.throws(() => parseTalkingHeadLighting('{"keyDirection":"left"}'), /lighting/i);
});
