import assert from 'node:assert/strict';
import test from 'node:test';
import { STATIC_CANVAS_MODELS as catalog } from '../catalog/model-catalog';
import { prepareReframeRun } from './depth-reframe';
import { buildReframePrompt } from './reframe-prompt';

for (const assets of [[], ['character'], ['outfit'], ['outfit', 'character']] as const) {
  test(`number final references, never send depth or apply generic wardrobe: ${assets}`, () => {
    const result = prepareReframeRun({ id: 'n', type: 'model', position: { x: 0, y: 0 }, data: {
      aspectRatio: '1:1', resolution: '2k', toolParams: { imageModelId: 'google:gemini-nano-banana-2.1', snapshotUrl: 'view' },
    } }, { originalImage: 'original', depthMap: 'depth', refImages: [...assets], reframeRefRoles: [...assets],
      videos: [], prompt: '黃昏柔光', characterRefPositions: [1] }, catalog);
    assert.ok(result.ok);
    const roles = ['view', 'original', ...[...assets].sort()];
    assert.deepEqual(result.inputs.refImages, roles);
    assert.equal(result.inputs.characterRefPositions, undefined);
    const prompt = result.inputs.prompt!;
    for (const term of ['圖 1', '圖 2', '鏡頭高度', '四肢方向', '透視關係', '畫面中的位置', '中景', '全身', '不得增加', '地面接觸', '背景結構連續', '空白', '破損邊緣', '重複紋理', '黃昏柔光', '不得改變機位']) assert.ok(prompt.includes(term), term);
    if (!assets.length) assert.doesNotMatch(prompt, /圖\s*[34]/);
    if (roles.includes('character')) assert.match(prompt, /圖 3.*人物.*臉型.*五官.*髮型.*身體比例/);
    else assert.match(prompt, /原圖.*身份/);
    if (roles.includes('outfit')) assert.match(prompt, new RegExp(`圖 ${roles.length}.*服裝.*配飾`));
  });
}

test('model preflight rejects unsupported aspect, size and total image count', () => {
  const node = { id:'n', type:'model' as const, position:{ x:0,y:0 }, data:{ aspectRatio:'1:1' as const, resolution:'2k' as const, toolParams:{ imageModelId:'google:gemini-nano-banana-2.1', snapshotUrl:'view' } } };
  const inputs = { originalImage:'original',depthMap:'map',refImages:[],videos:[] };
  assert.equal(prepareReframeRun({ ...node,data:{ ...node.data,aspectRatio:'21:9' } },inputs,catalog).ok,false);
  assert.equal(prepareReframeRun({ ...node,data:{ ...node.data,resolution:'720p' } },inputs,catalog).ok,false);
  assert.equal(prepareReframeRun(node,{ ...inputs,refImages:Array.from({length:13},(_,i)=>`ref${i}`),reframeRefRoles:Array(13).fill('character') },catalog).ok,false);
  // Seedream deduplicates by URL: duplicated references would change the numbering and bill.
  assert.equal(prepareReframeRun(node,{ ...inputs,refImages:['original'],reframeRefRoles:['character'] },catalog).ok,false);
});

test('MiniMax must not silently truncate the final camera and wardrobe constraints', () => {
  const run = prepareReframeRun({ id:'n', type:'model', position:{ x:0,y:0 }, data:{ aspectRatio:'1:1', resolution:'2k',
    toolParams:{ imageModelId:'minimax:MiniMax-H3-Image', snapshotUrl:'view' } } },
    { originalImage:'original',depthMap:'map',refImages:[],videos:[],prompt:'x'.repeat(32000) },catalog);
  assert.equal(run.ok, false);
});

test('empty scene stays empty and defaults to realism', () => {
  assert.match(buildReframePrompt(['view', 'original'], ''), /無人場景.*不得.*人/);
  assert.match(buildReframePrompt(['view', 'original'], ''), /寫實/);
});
