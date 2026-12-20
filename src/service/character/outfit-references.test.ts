import assert from 'node:assert/strict';
import test from 'node:test';
import { outfitReferencePlan, validatedOutfitImages } from './outfit-references';

const top = { handle: 'top', url: 'https://store.public.blob.vercel-storage.com/tee.webp' };
const shoes = { handle: 'shoes', url: '/character-looks/shoes-white.webp?v=6' };

test('keeps wardrobe images separate from identity photos, with exact 1-based slots', () => {
  const images = validatedOutfitImages([top, shoes]);
  const portrait = outfitReferencePlan(['portrait'], ['photo'], images, true);
  assert.deepEqual(portrait.urls, ['portrait', 'photo', top.url]);
  assert.match(portrait.guide, /3: top/);
  const body = outfitReferencePlan(['portrait', 'body'], ['photo'], images);
  assert.equal(body.urls.length, 5);
  assert.match(body.urls[4], /^https:\/\/www.scro.io\/character-looks\//);
  assert.match(body.guide, /4: top.*5: shoes/);
  assert.match(body.guide, /print placement/);
});

test('preserves anchors and clothing before optional extra photos, never silently drops garments', () => {
  const plan = outfitReferencePlan(['a','b'], ['1','2','3','4','5','6'], [top]);
  assert.equal(plan.urls.length, 8);
  assert.equal(plan.photoCount, 5);
  assert.equal(plan.urls[7], top.url);
  assert.throws(() => validatedOutfitImages([{ ...top, url: 'https://example.org/no' }]));
  assert.throws(() => validatedOutfitImages([{ ...top, handle: 'prompt' }]));
  assert.throws(() => validatedOutfitImages(Array.from({length:7}, (_,i) => ({handle:'looks',url:top.url+i}))));
});
