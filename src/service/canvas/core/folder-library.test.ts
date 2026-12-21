import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardCanvases } from './folder-library';

const projects = [
  { id: 'a', title: 'First', folderId: 'folder' },
  { id: 'b', title: 'Second' },
  { id: 'c', title: 'Third' },
];
const opens = { a: '2026-12-01', b: '2026-12-02', revoked: '2026-12-03' };

test('recent only includes opened, accessible projects in personal open order', () => {
  assert.deepEqual(dashboardCanvases(projects, 'recent', opens, ''), [projects[1], projects[0]]);
  assert.deepEqual(dashboardCanvases(projects, 'recent', {}, ''), []);
  assert.deepEqual(dashboardCanvases(projects, 'unfiled', opens, ' THIR '), [projects[2]]);
  assert.deepEqual(dashboardCanvases(projects, 'folder', opens, ''), [projects[0]]);
  assert.deepEqual(dashboardCanvases(projects, 'all', opens, ''), projects);
});
