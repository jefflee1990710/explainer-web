import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { buildPublication, plazaDetail, copyPublication, editorState } from './plaza';

const host = 'https://demo.public.blob.vercel-storage.com/';
const position = { x: 0, y: 1 };
const project: CanvasProject = {
  _id: new ObjectId(), clerkUserId: 'private-owner', title: 'private-title', createdAt: new Date(), updatedAt: new Date(),
  viewport: { x: 0, y: 0, zoom: 1 }, edges: [], groups: [],
  nodes: [
    { id: 'a', position, type: 'media', data: { mediaKind: 'image', mediaUrl: host + 'a.jpg' } },
    { id: 'b', position, type: 'model', data: { outputKind: 'video', outputUrl: host + 'b.mp4', prompt: `film ${host}private.mp4`, toolParams: { voiceId: 'private', style: 'ink' } } },
    { id: 'c', position, type: 'media', data: { mediaKind: 'image', mediaUrl: host + 'private.jpg' } },
  ],
};
const input = { revision: editorState(project, null).revision, version: null, confirmed: true, title: 'Demo', description: 'How to', coverId: 'a', resultId: 'b' };

test('snapshot exposes only selected previews and keeps the graph independent of later edits', () => {
  const source = { ...project, nodes: structuredClone(project.nodes) };
  const post = buildPublication(source, input);
  source.nodes[1].data.prompt = 'private draft';
  assert.doesNotMatch(JSON.stringify(plazaDetail(post)), /private/);
  assert.doesNotMatch(JSON.stringify(post.graph), /https|private|mp4/);
  assert.equal(post.graph.nodes[1].data.toolParams?.style, 'ink');
  assert.equal(post.graph.nodes.length, 3);
  assert.equal(post.result.url, host + 'b.mp4');
  assert.equal(buildPublication(project, { ...input, resultId: 'a' }).result.kind, 'image');
});

test('suggests the last available stage, not the last upload, without overriding a published selection', () => {
  const source = structuredClone(project.nodes);
  source.push({id:'start',type:'model',position,data:{outputKind:'image',outputUrl:host+'start.jpg'}});
  const flow = {...project,nodes:source,edges:[{id:'wire',source:'start',target:'b',sourceHandle:'output',targetHandle:'startImage'}]};
  const state = editorState(flow, null);
  assert.equal(state.suggestedResultId, 'b');
  const post = buildPublication(flow, {...input,revision:state.revision,resultId:'start'});
  assert.equal(editorState(flow,post).suggestedResultId,'start');
  delete source[1].data.outputUrl;
  assert.equal(editorState(flow,null).suggestedResultId,'start');
});

test('rejects stale drafts, invalid choices, empty fields and missing consent', () => {
  for (const patch of [{ revision: 'old' }, { coverId: 'b' }, { resultId: 'missing' }, { title: ' ' }, { description: '' }, { confirmed: false }]) {
    assert.throws(() => buildPublication(project, { ...input, ...patch }));
  }
  const edited = structuredClone(project.nodes);
  edited[0].data.mediaUrl = 'https://example.com/untrusted';
  assert.equal(editorState({ ...project, nodes: edited }, null).choices.length, 2);
});

test('removed and superseded publications cannot be copied, valid copies use graph only', async () => {
  const post = buildPublication(project, input);
  const version = post.version.toHexString();
  await assert.rejects(copyPublication('visitor', null, version));
  await assert.rejects(copyPublication('visitor', post, new ObjectId().toHexString()));
  await copyPublication('visitor', post, version, async (user, graph) => {
    assert.equal(user, 'visitor');
    assert.deepEqual(graph, post.graph);
    assert.doesNotMatch(JSON.stringify(graph), /private|https/);
    return project;
  });
});
