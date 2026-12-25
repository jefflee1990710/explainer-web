import assert from 'node:assert/strict';
import test from 'node:test';
import { commerceTemplates, commerceLocales, guideLanguage, guidePath, guideAlternates } from './catalog';
import { commerceGuide } from './guides';
import { commerceEstimate } from './estimate';
import type { CanvasNode } from '@/model/canvas';

test('every commerce guide has localized, reciprocal URLs and reachable related guides', () => {
  const urls = new Set<string>();
  const titles = new Set<string>();
  assert.equal(new Set(commerceTemplates.map(t=>t.id)).size,12);
  for (const { index, slug } of commerceTemplates) {
    const languages = guideAlternates('https://www.scro.io',slug);
    assert.equal(languages['x-default'], languages.en);
    for (const code of commerceLocales) {
      const guide = commerceGuide(index, guideLanguage(code));
      assert.equal(guide.steps.length,3);
      assert.ok(guide.faq.length>=2 && guide.tips.length && guide.example && guide.intro && guide.description);
      assert.ok(guide.related.every(n=>n!==index && commerceTemplates[n-1]));
      assert.equal(languages[code],`https://www.scro.io${guidePath(slug,code)}`);
      urls.add(languages[code]); titles.add(guide.title);
    }
  }
  assert.equal(urls.size,36); assert.equal(titles.size,36);
});

test('four poses include the identity shot; token-priced writers are not advertised as free', () => {
  const node = (modelId:string):CanvasNode=>({id:modelId,type:'model',position:{x:0,y:0},data:{modelId}});
  const photos = Array.from({length:4},()=>node('argolink:gpt-image-2.6-sunburst'));
  assert.deepEqual(commerceEstimate(photos),{images:4,texts:0,videos:0,mediaUsd:0.108});
  assert.deepEqual(commerceEstimate([...photos,node('google:gemini-3.8-flash')]),{images:4,texts:1,videos:0,mediaUsd:0.108});
  assert.equal(commerceEstimate([node('unavailable')]),null);
});
