import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { modelRestrictions, nodeRestrictionIssues, connectionRestrictionIssue } from './model-restrictions';

const node = (modelId: string, data: CanvasNode['data'] = {}): CanvasNode => ({ id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId, ...data } });
const wires = (...handles: string[]): CanvasEdge[] => handles.map((targetHandle, i) => ({ id: String(i), source: `s${i}`, sourceHandle: 'output', target: 'n', targetHandle }));
const issues = (modelId: string, handles: string[], data: CanvasNode['data'] = {}) => {
  const n = node(modelId, data);
  const spec = STATIC_CANVAS_MODELS.find(s => s.id === modelId);
  assert.ok(spec, modelId);
  return nodeRestrictionIssues(n, wires(...handles), spec);
};

test('Kling 4.5 validates frame dependency, whole seconds and full-render resolution', () => {
  const id = 'higgsfield:kling-video/v4.5-preview';
  assert.match(issues(id, ['endImage']).join(' '), /endImage requires startImage/);
  assert.match(issues(id, ['refImages']).join(' '), /does not support reference/);
  assert.match(issues(id, [], { durationSeconds: 4.5 }).join(' '), /duration/);
  assert.match(issues(id, [], { durationSeconds: 46 }).join(' '), /duration/);
  assert.deepEqual(issues(id, [], { resolution: '480p' }), []);
  assert.match(issues(id, [], { resolution: '720p' }).join(' '), /resolution/);
  assert.deepEqual(issues(id, ['startImage', 'endImage'], { durationSeconds: 45, resolution: '1080p', aspectRatio: '21:9' }), []);
});

test('Higgsfield Kling 4.5 permits 3 seconds and shares frame and resolution checks', () => {
  const id = 'higgsfield:kling-video/v4.5-preview';
  assert.deepEqual(issues(id, [], { durationSeconds: 3, resolution: '1080p' }), []);
  for (const durationSeconds of [2, 3.5, 46]) assert.match(issues(id, [], { durationSeconds }).join(' '), /duration/);
  assert.match(issues(id, ['endImage']).join(' '), /requires startImage/);
  assert.match(issues(id, ['refAudio']).join(' '), /does not support reference/);
  assert.deepEqual(issues(id, [], { resolution: '480p' }), []);
  assert.match(issues(id, [], { resolution: '720p' }).join(' '), /resolution/);
  const spec = STATIC_CANVAS_MODELS.find(s => s.id === id)!;
  assert.equal(modelRestrictions(spec).adaptiveFramesOnly, true);
  assert.match(modelRestrictions(spec).hints.join(' '), /3–45/);
});

test('frame ratio behavior is shared by cards and assistant model guidance', () => {
  for (const id of ['higgsfield:kling-video/v4.5-preview', 'openrouter:bytedance/seedance-2.5']) {
    const spec = STATIC_CANVAS_MODELS.find(s => s.id === id)!;
    const rules = modelRestrictions(spec);
    assert.equal(rules.adaptiveFramesOnly, true, id);
    assert.match(rules.hints.join(' '), /aspect ratio.*first frame/i);
  }
  assert.equal(modelRestrictions(STATIC_CANVAS_MODELS.find(s => s.id === 'openrouter:bytedance/seedance-2.0')!).adaptiveFramesOnly, false);
});

test('Muse supports 20 image references, 720p and whole seconds only', () => {
  const id = 'openrouter:meta/muse-video-2';
  assert.deepEqual(issues(id, Array(20).fill('refImages'), { durationSeconds: 30, resolution: '720p', aspectRatio: '21:9' }), []);
  assert.match(issues(id, Array(21).fill('refImages')).join(' '), /accepts at most 20/);
  assert.match(issues(id, [], { durationSeconds: 4.5 }).join(' '), /duration/);
  assert.match(issues(id, [], { resolution: '1080p' }).join(' '), /resolution/);
});

test('Muse rejects unsupported frames and metered video references before execution', () => {
  const id = 'openrouter:meta/muse-video-2';
  for (const handle of ['startImage', 'endImage']) {
    assert.match(issues(id, [handle]).join(' '), /reference images/i);
    assert.match(connectionRestrictionIssue(node(id), wires(handle)) ?? '', /reference images/i);
  }
  assert.match(issues(id, ['video']).join(' '), /video references.*not enabled/i);
  assert.match(issues(id, ['refAudio']).join(' '), /requires an image/);
  assert.deepEqual(issues(id, ['refImages', 'refAudio']), []);
});

test('MiniMax frame/reference modes reject video and audio in either order', () => {
  for (const id of ['minimax:MiniMax-H3', 'minimax:MiniMax-H3-Max', 'openrouter:minimax/hailuo-3']) {
    const n = node(id);
    for (const [a, b] of [['startImage', 'video'], ['refAudio', 'endImage'], ['refImages', 'startImage']]) {
      assert.match(connectionRestrictionIssue(n, wires(a, b)) ?? '', /mutually exclusive/);
      assert.match(connectionRestrictionIssue(n, wires(b, a)) ?? '', /mutually exclusive/);
    }
  }
});
test('Omni aggregate image cap counts frames and references before outputs exist', () => {
  const id = STATIC_CANVAS_MODELS.find(s => s.provider === 'google' && s.category === 'video')!.id;
  assert.match(issues(id, ['startImage', 'endImage', ...Array(5).fill('refImages')]).join(' '), /6.*images/);
  assert.match(issues(id, ['startImage', 'endImage'], { durationSeconds: 15 }).join(' '), /10s/);
  assert.deepEqual(issues(id, ['startImage', ...Array(5).fill('refImages')], { durationSeconds: 15 }), []);
});
test('Seedance validates end dependencies, audio-only mode, resolution and whole seconds', () => {
  const id = 'openrouter:bytedance/seedance-2.0-mini';
  assert.match(issues(id, ['endImage']).join(' '), /endImage requires startImage/);
  assert.match(issues(id, ['refAudio']).join(' '), /audio.*image or video/i);
  assert.match(issues(id, [], { resolution: '2k' }).join(' '), /resolution/);
  assert.match(issues(id, [], { durationSeconds: 4.5 }).join(' '), /duration/);
  assert.deepEqual(issues('openrouter:bytedance/seedance-2.5', ['refAudio']), []);
});
test('saved graphs cannot bypass image or text model reference caps', () => {
  for (const spec of STATIC_CANVAS_MODELS.filter(s => s.category === 'image' || s.category === 'text')) {
    const port = spec.inputs.find(p => p.id === 'refImages');
    if (!port) continue;
    assert.match(nodeRestrictionIssues(node(spec.id), wires(...Array(port.maxConnections + 1).fill('refImages')), spec).join(' '), /accepts at most/);
  }
});

test('Scene Cutaway shares its two-image cap with connections, cards and assistant preflight', () => {
  const id = 'scro:scene-cutaway';
  assert.deepEqual(issues(id, ['refImages', 'refImages']), []);
  assert.equal(connectionRestrictionIssue(node(id), wires('refImages', 'refImages')), undefined);
  assert.match(issues(id, ['refImages', 'refImages', 'refImages']).join(' '), /accepts at most 2/);
  assert.equal(STATIC_CANVAS_MODELS.find(spec => spec.id === id)?.inputs.find(port => port.id === 'refImages')?.maxConnections, 2);
});

test('agent duration defaults choose a supported discrete value', async () => {
  const { clampDuration } = await import('@/service/canvas-agent/working-graph');
  for (const spec of STATIC_CANVAS_MODELS) {
    const durations = modelRestrictions(spec).durations;
    if (durations?.length && spec.supportsDuration !== false) assert.ok(durations.includes(clampDuration(spec, 7)!), spec.id);
  }
});

test('provider normalization is not mistaken for forbidden wiring', () => {
  assert.deepEqual(issues('minimax:MiniMax-H3', ['endImage']), []);
  assert.deepEqual(issues('openrouter:heygen/heygen-video-1', ['startImage', 'refImages']), []);
});

test('all catalog duration and resolution options yield usable defaults', () => {
  for (const spec of STATIC_CANVAS_MODELS) {
    const rules = modelRestrictions(spec);
    if (rules.durations?.length && spec.defaultDurationSeconds !== undefined) assert.ok(rules.durations.includes(spec.defaultDurationSeconds), spec.id);
    if (rules.defaultResolution) assert.ok(rules.resolutions?.includes(rules.defaultResolution), spec.id);
  }
});
