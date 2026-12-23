import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { findCanvasModel } from '../catalog/model-catalog';
import { formatCanvasModelCostUsd } from '../catalog/pricing';
import { nodeRestrictionIssues } from '../core/model-restrictions';
import { resolveNodeInputs, validateEdgeConnection } from '../core/graph';

test('normal estimation accepts exactly one original, never a depth port or prompt', () => {
  const modelId = 'scro:normal-estimation';
  const spec = findCanvasModel(modelId)!;
  assert.equal(formatCanvasModelCostUsd(spec), '$0.018');
  assert.deepEqual(spec.inputs.map(p => p.id), ['originalImage']);
  const position = { x: 0, y: 0 };
  const target = { id: 'n', type: 'model' as const, data: { modelId }, position };
  const nodes = [target, { id: 'p', type: 'media' as const, position, data: { mediaKind: 'image' as const, mediaUrl: 'p.png' } }];
  const wire = { id: 'w', source: 'p', target: 'n', sourceHandle: 'output', targetHandle: 'originalImage' };
  assert.ok(validateEdgeConnection(nodes, [], wire).valid);
  assert.ok(!validateEdgeConnection(nodes, [], { ...wire, targetHandle: 'depthMap' }).valid);
  assert.ok(nodeRestrictionIssues(target, [], spec).length);
  assert.ok(nodeRestrictionIssues({ ...target, data: { modelId, prompt: 'depth' } }, [wire], spec).length);
  assert.equal(spec.available, true);
  assert.deepEqual(nodeRestrictionIssues(target, [wire], spec), []);
  const view = { ...target, id: 'view', data: { modelId: 'scro:depth-reframe' } };
  const output = { ...wire, source: 'n', target: 'view' };
  assert.ok(!validateEdgeConnection([...nodes, view], [], { ...output, targetHandle: 'depthMap' }).valid);
  assert.ok(validateEdgeConnection([...nodes, view], [], { ...output, targetHandle: 'refImages' }).valid);
  assert.equal(resolveNodeInputs('n', nodes, [wire]).inputs.originalImage, 'p.png');
  assert.ok(!resolveNodeInputs('n', nodes, [wire, { ...wire, id: 'extra' }]).ok);
});

test('near-white gradients produce aligned OpenGL normals with correct axes and flat borders', async () => {
  const { depthToNormals } = await import('./normal-estimation');
  for (const vertical of [false, true]) {
    const values = [0,0,0,64,128,192,255,255,255];
    const pixels = Buffer.from(Array.from({length:81}, (_, i) => values[vertical ? Math.floor(i / 9) : i % 9]));
    const input = await sharp(pixels, {raw:{width:9,height:9,channels:1}}).png().toBuffer();
    const output = await depthToNormals(input);
    const {data,info} = await sharp(output).raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height,info.channels],[9,9,3]);
    assert.deepEqual([...data.subarray(0,3)], [128,128,255]);
    const [r,g,b] = data.subarray(120,123);
    assert.ok(vertical ? r === 128 && g > 128 : r < 128 && g === 128);
    assert.ok(b > 128 && b < 255);
  }
});

test('existing MoGe receipts still poll the original provider', async () => {
  const { pollEstimation } = await import('./depth-estimation');
  const calls: string[] = [];
  const runtime = { key: 'test', nearWhite: null, persist: async () => '', request: async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(init?.method, 'GET');
    calls.push(String(url));
    if (String(url).endsWith('/status')) return Response.json({status:'COMPLETED'});
    return Response.json({normal_map:{url:'https://v3.fal.media/normal.png'},image:{url:'https://v3.fal.media/not-normal.png'}});
  }};
  assert.equal(calls.length, 0);
  assert.deepEqual(await pollEstimation('test-job', runtime, 'normals', 'microsoft/moge-2'), {status:'done',url:'https://v3.fal.media/normal.png'});
  assert.ok(calls.every(url => url.startsWith('https://queue.fal.run/microsoft/moge-2')));
});

test('legacy jobs retain their original endpoint and 410 failures identify the result stage', async () => {
  const { pollEstimation } = await import('./depth-estimation');
  const calls: string[] = [];
  const runtime = {key:'test',nearWhite:null,persist:async()=>'',request:async(url: string | URL | Request) => {
    calls.push(String(url));
    return String(url).endsWith('/status') ? Response.json({status:'COMPLETED'}) : Response.json({detail:'deprecated'}, {status:410});
  }};
  await assert.rejects(pollEstimation('old-job',runtime,'normals'), /result HTTP 410/);
  assert.deepEqual(calls, ['https://queue.fal.run/fal-ai/marigold-v2/requests/old-job/status', 'https://queue.fal.run/fal-ai/marigold-v2/requests/old-job']);
  calls.length = 0;
  await assert.rejects(pollEstimation('../escape',runtime,'normals','microsoft/moge-2'));
  assert.equal(calls.length, 0);
});

test('MoGe normal responses never substitute a depth or generic image for missing normals', async () => {
  const { pollEstimation } = await import('./depth-estimation');
  const runtime = {key:'test',nearWhite:null,persist:async()=>'',request:async(url: string | URL | Request) =>
    Response.json(String(url).endsWith('/status') ? {status:'COMPLETED'} : {image:{url:'https://v3.fal.media/depth.png'},normal_map:null})};
  await assert.rejects(pollEstimation('job',runtime,'normals','microsoft/moge-2'), /Missing estimation image/);
});

test('normal padding is reversible, RGB intact, even for odd and oversized frames', async () => {
  const { prepareNormalSource, alignNormals } = await import('./normal-estimation');
  for (const [width, height] of [[19, 31], [512, 512], [4033, 2191], [7, 2048]]) {
    const png = await sharp({ create: { width, height, channels: 3, background: '#8050ff' } }).png().toBuffer();
    const padded = await prepareNormalSource({ png, width, height });
    const { width: w, height: h } = padded.imageSize;
    assert.ok(w % 16 === 0 && h % 16 === 0 && Math.max(w, h) <= 2048 && Math.max(w, h) <= 16 * Math.min(w, h));
    const out = await alignNormals(padded.png, width, height);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [width, height, 3]);
    assert.deepEqual([...data.subarray(0, 3)], [128, 80, 255]);
    assert.deepEqual([...data.subarray(-3)], [128, 80, 255]);
  }
});

test('normal output rejects unexpected framing, grayscale and non-PNG images', async () => {
  const { alignNormals } = await import('./normal-estimation');
  const image = sharp({ create: { width: 32, height: 32, channels: 3, background: '#8080ff' } });
  await assert.rejects(alignNormals(await image.clone().png().toBuffer(), 33, 32));
  await assert.rejects(alignNormals(await image.clone().greyscale().png().toBuffer(), 32, 32));
  await assert.rejects(alignNormals(await image.clone().jpeg().toBuffer(), 32, 32));
});
