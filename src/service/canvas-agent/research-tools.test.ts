import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildResearchTools } from './research-tools';
test('prompt library returns the exact guide by catalog ID only', async () => {
  const search = buildResearchTools().search_prompt_library;
  for (const [query, slug] of [
    ['higgsfield:kling-video/v4.5-preview', 'kling-4-5-preview'],
    ['argolink:kling-4.5-preview', 'kling-4-5-preview'],
    ['openrouter:bytedance/seedance-2.5', 'seedance-2-5'],
    ['openrouter:bytedance-seed/seedream-5-5', 'seedream-5-5'],
    ['openrouter:alibaba/wan-3.0', 'wan-3-0'],
  ]) {
    const result = await search.execute!({query}, options);
    assert.ok(JSON.stringify(result).includes(`learn/${slug}-prompt-guide`), query);
    assert.deepEqual(await search.execute!({query: `${query}-flash`}, options), []);
  }
});

const options = {toolCallId:'test',messages:[],context:{}};

test('stock sources are limited to provider links with attribution and no API keys', async () => {
  const tools = buildResearchTools({...process.env,PEXELS_API_KEY:'private',PIXABAY_API_KEY:'private',UNSPLASH_ACCESS_KEY:'private'}, async url => {
    const host = new URL(String(url)).hostname;
    if (host === 'api.pexels.com') return Response.json({videos:[{url:'https://www.pexels.com/video/1',user:{name:'Alex'}},{url:'https://other.com/',user:'X'}]});
    if (host === 'pixabay.com') return Response.json({hits:[{pageURL:'https://pixabay.com/videos/2',user:'Alex'}]});
    return Response.json({results:[{links:{html:'https://unsplash.com/photos/3'},user:{name:'Alex'}}]});
  });
  for (const provider of ['pexels','pixabay','unsplash'] as const) {
    const result = await tools.search_stock_media.execute!({provider,query:'Tokyo',kind:provider==='unsplash'?'image':'video'},options);
    assert.match(JSON.stringify(result), /Alex/);
    assert.doesNotMatch(JSON.stringify(result),/private|other.com/);
  }
  assert.match(JSON.stringify(await tools.search_prompt_library.execute!({query:'Kling impact'},options)), /recoil/);
});
