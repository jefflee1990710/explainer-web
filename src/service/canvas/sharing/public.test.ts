import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import type { Collection } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { publicGraph, publicFilter, managePublicLink, readPublicCanvas, copyPublicCanvas } from './public';

const project = {
  title: 'Demo', clerkUserId: 'private-owner', resourceGrants: [],
  nodes: [{ id: 'm', type: 'media' as const, position: { x: 4, y: 9 }, data: { mediaKind: 'image' as const, mediaUrl: 'https://example.com/private', fileName: 'private.jpg' } },
    { id: 'n', type: 'model' as const, position: { x: 500, y: 9 }, data: { modelId: 'test', prompt: 'hello', seed: 7, characterId: 'private', lastJobId: 'private', outputUrl: 'https://example.com/private', outputKind: 'image' as const, toolParams: { ttsVoiceId: 'private', styleId: 'ink', characterIds: ['private'], sequence: { clips: [{ nodeId: 'm', url: 'private', duration: 2 }] }, sketchUrl: 'private', planDraft: 'private' } } }],
  edges: [{ id: 'e', source: 'm', target: 'n', sourceHandle: 'output', targetHandle: 'image' }],
  groups: [{ id: 'g', title: 'Scene', color: 'lime' as const, kind: 'custom' as const, memberIds: ['m','n'], params: { characterId: 'private', language: 'en' } }],
};

test('public view shows previews while copy keeps setup and empty media slots', () => {
  const view = publicGraph(project, 'view');
  assert.equal(view.nodes[0].data.mediaUrl, project.nodes[0].data.mediaUrl);
  assert.equal(view.nodes[1].data.outputUrl, project.nodes[1].data.outputUrl);
  assert.doesNotMatch(JSON.stringify(view), /private-owner|lastJobId|characterId|ttsVoiceId/);
  const copy = publicGraph(project, 'copy');
  assert.doesNotMatch(JSON.stringify(copy), /private/);
  assert.deepEqual(copy.nodes[0].data, { mediaKind: 'image' });
  assert.deepEqual(copy.nodes[1].data, { modelId: 'test', prompt: 'hello', seed: 7, toolParams: { styleId: 'ink', sequence: { clips: [{ nodeId: 'm', duration: 2 }] } } });
  assert.deepEqual(copy.edges, project.edges);
  assert.deepEqual(copy.groups[0].params, { language: 'en' });
  assert.equal(project.nodes[1].data.characterId, 'private');
});

test('public lookup requires both project ID and current random key', () => {
  const id = new ObjectId();
  const key = 'a'.repeat(32);
  assert.deepEqual(publicFilter(`${id}-${key}`), { _id: id, publicLinkKey: key });
  assert.equal(publicFilter(String(id)), null);
  assert.equal(publicFilter(''), null);
});

test('owner controls links, revocation blocks stale copies and re-enabling rotates the link', async () => {
  const id = new ObjectId();
  let key: string | undefined;
  const projects = async () => ({
    updateOne(filter: { clerkUserId: string }, update: { $set?: { publicLinkKey: string } }) {
      if (filter.clerkUserId === project.clerkUserId) key = update.$set ? key ?? update.$set.publicLinkKey : undefined;
    },
    findOne(filter: { clerkUserId?: string; publicLinkKey?: string }) {
      const accepted = filter.clerkUserId === project.clerkUserId || (key && filter.publicLinkKey === key);
      return accepted ? { ...project, _id: id, publicLinkKey: key } : null;
    },
  }) as unknown as Collection<CanvasProject>;
  const manage = (action: 'enable' | 'disable' | 'get') => managePublicLink(project.clerkUserId, String(id), action, projects);
  await assert.rejects(managePublicLink('editor', String(id), 'enable', projects));
  assert.equal(await manage('get'), null);
  const path = await manage('enable');
  assert.ok(path);
  assert.equal(await manage('get'), path);
  const token = path.split('/').pop()!;
  const read = (value: string) => readPublicCanvas(value, projects);
  const copyId = new ObjectId();
  let copies = 0;
  const copy = () => copyPublicCanvas('visitor', token, read, async (user, input) => {
    copies++;
    assert.equal(user, 'visitor');
    assert.doesNotMatch(JSON.stringify(input), /private|publicLinkKey|resourceGrants/);
    return { _id: copyId } as CanvasProject;
  });
  assert.equal(await copy(), String(copyId));
  await manage('disable');
  assert.equal(await copy(), null);
  assert.notEqual(await manage('enable'), path);
  assert.equal(await copy(), null);
  assert.equal(copies, 1);
});
