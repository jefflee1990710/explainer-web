import assert from 'node:assert/strict';
import test from 'node:test';
import { batchPlan, centerCrop, runBatch, imageSizes } from './canvas-export-batch';

const image = { id: 'a', label: '海/報.jpg', kind: 'image', url: 'https://example.test/x.jpg?sig=1' } as const;

test('names remain distinct for duplicate labels and multiple crops, preserving non-image originals', () => {
  const plan = batchPlan([image, { ...image, id: 'b' }, { ...image, id: 'v', kind: 'video', label: 'Clip', url: '/clip.webm' }], 'My: project', true, imageSizes.slice(0, 2));
  assert.equal(plan.length, 7);
  assert.equal(new Set(plan.map(job => job.name)).size, 7);
  assert.match(plan[0].name, /海.*報.*\.jpg$/);
  assert.match(plan[1].name, /1080x1080\.png$/);
  assert.match(plan[6].name, /Clip.*\.webm$/);
  assert.ok(plan.every(job => !/[/:?]/.test(job.name)));
  assert.equal(batchPlan([image], '', false, []).length, 0);
});

test('a dotted node label cannot override the media extension', () => {
  const [job] = batchPlan([{ ...image, label: 'Poster.v12' }], 'Campaign', true, []);
  assert.match(job.name, /Poster\.v12\.jpg$/);
});

test('center crop keeps the largest centered source rectangle for each aspect', () => {
  assert.deepEqual(centerCrop(1600, 900, 1, 1), [350, 0, 900, 900]);
  assert.deepEqual(centerCrop(900, 1600, 1, 1), [0, 350, 900, 900]);
  for (const { width, height } of imageSizes) {
    const [x, y, w, h] = centerCrop(1234, 567, width, height);
    assert.ok(x >= 0 && y >= 0 && w + x <= 1234 && h + y <= 567);
    assert.ok(Math.abs(w / h - width / height) < 1e-8);
  }
});

test('only the first successful browser handoff reports a download, without arguments', async () => {
  const jobs = batchPlan([image], 'Demo', true, imageSizes);
  const reported: unknown[][] = [];
  const report = (...args: unknown[]) => { reported.push(args); };
  const source = async () => new Blob(['mock']);
  await runBatch(jobs, () => {}, source, async () => { throw Error('blocked'); }, report);
  assert.deepEqual(reported, []);
  await runBatch(jobs, () => {}, source, async () => {}, report);
  assert.deepEqual(reported, [[]]);
});

test('batch progresses after failures and reuses each source across variants', async () => {
  const jobs = batchPlan([image, { ...image, id: 'b', url: '/b' }], 'Demo', true, imageSizes.slice(0, 1));
  const progress: number[] = [];
  const sources: string[] = [];
  const saved: string[] = [];
  await runBatch(jobs, state => progress.push(state.done), async url => {
    sources.push(url);
    if (url === '/b') throw new Error('offline');
    return new Blob(['original']);
  }, async job => { saved.push(job.name); }).then(result => assert.deepEqual(result.failed, jobs.slice(2).map(job => job.name)));
  assert.deepEqual(progress, [1, 2, 3, 4]);
  assert.deepEqual(saved, jobs.slice(0, 2).map(job => job.name));
  assert.deepEqual(sources, [image.url, '/b']);
});
