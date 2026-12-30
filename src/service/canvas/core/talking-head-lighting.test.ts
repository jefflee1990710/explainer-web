import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TALKING_HEAD_LIGHTING_ANALYSIS_PROMPT,
  TALKING_HEAD_LIGHTING_FALLBACK,
  formatTalkingHeadLighting,
  parseTalkingHeadLighting,
} from './talking-head-lighting';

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

test('lighting analysis asks for observed light and a slight ambient tint', () => {
  assert.match(TALKING_HEAD_LIGHTING_ANALYSIS_PROMPT, /slight ambient/i);
  assert.match(TALKING_HEAD_LIGHTING_ANALYSIS_PROMPT, /cinematic|golden hour|color-grade/i);
});

test('lighting fallback keeps skin and clothing colors', () => {
  assert.match(TALKING_HEAD_LIGHTING_FALLBACK, /natural skin/i);
  assert.match(TALKING_HEAD_LIGHTING_FALLBACK, /clothing colors/i);
  assert.match(TALKING_HEAD_LIGHTING_FALLBACK, /white fabric stays white/i);
  assert.doesNotMatch(TALKING_HEAD_LIGHTING_FALLBACK, /exactly/i);
});
