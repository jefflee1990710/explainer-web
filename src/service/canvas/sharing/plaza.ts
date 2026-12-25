import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { canvasProjectsCollection } from '@/dao/canvas';
import { plazaCollection } from '@/dao/canvas-plaza';
import type { CanvasProject } from '@/model/canvas';
import type { CanvasPublication, PlazaInput, PlazaMedia } from '@/model/canvas-plaza';
import { isAllowedCanvasMediaUrl } from '../execution/media-url-guard';
import { revisionViewFromGraph } from '../history/reconstruct';
import { createCanvasProject } from '../use-cases/projects';
import { publicGraph, cleanSettings } from './public';
import { computeExecutionWaves } from '../core/graph/waves';

// Suggest the deepest ready output for new listings. Publication still requires explicit review.
function suggestedResult(project: CanvasProject, choices: { id: string }[]) {
  const ready = new Set(choices.map(choice => choice.id));
  try {
    return computeExecutionWaves(project.nodes, project.edges).flat().reverse().find(id => ready.has(id)) ?? '';
  } catch {
    return ''; // Leave selection manual for invalid graphs.
  }
}

const objectId = z.string().regex(/^[a-f0-9]{24}$/).transform(id => new ObjectId(id));
const publishSchema = z.object({
  title: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(2000),
  coverId: z.string().min(1), resultId: z.string().min(1), confirmed: z.literal(true),
  version: objectId.nullable(), revision: z.string().length(64),
});

async function ownedProject(owner: string, id: string) {
  const project = await (await canvasProjectsCollection()).findOne({ _id: objectId.parse(id), clerkUserId: owner });
  if (!project) throw Error('Canvas unavailable');
  return project;
}

export function editorState(project: CanvasProject, post: CanvasPublication | null) {
  const choices: (PlazaMedia & { id: string; label: string })[] = [];
  for (const { id, type, data } of project.nodes) {
    if (type !== 'media' && type !== 'model') continue;
    const kind = type === 'media' ? data.mediaKind : data.outputKind;
    const url = type === 'media' ? data.mediaUrl : data.outputUrl;
    if ((kind === 'image' || kind === 'video') && url && isAllowedCanvasMediaUrl(url)) {
      choices.push({ id, kind, url, label: data.label || data.fileName || data.modelId || id });
    }
  }
  // Include output replacements even when a background update didn't touch updatedAt.
  const revision = createHash('sha256').update(JSON.stringify([project.nodes, project.edges, project.groups])).digest('hex');
  const draft = post ? { title: post.title, description: post.description, coverId: post.coverId, resultId: post.resultId } : null;
  return { choices, revision, version: post?.version.toHexString() ?? null, draft,
    suggestedResultId: post?.resultId ?? suggestedResult(project, choices) };
}

export async function getPlazaEditor(owner: string, id: string) {
  const project = await ownedProject(owner, id);
  return editorState(project, await (await plazaCollection()).findOne({ _id: project._id }));
}

export function buildPublication(project: CanvasProject, input: PlazaInput): CanvasPublication {
  const { title, description, coverId, resultId, revision } = publishSchema.parse(input);
  const state = editorState(project, null);
  const cover = state.choices.find(item => item.id === coverId);
  const result = state.choices.find(item => item.id === resultId);
  if (revision !== state.revision || cover?.kind !== 'image' || !result) throw Error('Review the current canvas before publishing');
  const graph = publicGraph({ ...project, title }, 'copy');
  for (const group of graph.groups) {
    if (group.params) group.params = cleanSettings(group.params) as typeof group.params;
  }
  // Prompts and nested tool strings may contain inline media references.
  const cleaned = JSON.parse(JSON.stringify(graph, (_, value) => typeof value === 'string'
    ? value.replace(/(?:https?:\/\/|blob:|data:[^\s,]*,)[^\s"'<>]+/gi, '[media]') : value));
  return { _id: project._id, version: new ObjectId(), title, description, coverId, resultId,
    coverUrl: cover.url, result: { kind: result.kind, url: result.url }, graph: cleaned };
}

export async function publishPlaza(owner: string, id: string, input: PlazaInput) {
  const post = buildPublication(await ownedProject(owner, id), input);
  const collection = await plazaCollection();
  if (input.version === null) await collection.insertOne(post);
  else {
    const result = await collection.replaceOne({ _id: post._id, version: objectId.parse(input.version) }, post);
    if (!result.matchedCount) throw Error('Publication changed');
  }
  return post.version.toHexString();
}

export async function unpublishPlaza(owner: string, id: string, version: string) {
  const { _id } = await ownedProject(owner, id);
  const result = await (await plazaCollection()).deleteOne({ _id, version: objectId.parse(version) });
  if (!result.deletedCount) throw Error('Publication changed');
}

// A removed source must disappear even if deleted through a bulk cleanup path.
const liveSource = [
  { $lookup: { from: 'canvas_projects', localField: '_id', foreignField: '_id', pipeline: [{ $project: { _id: 1 } }], as: 'source' } },
  { $match: { 'source.0': { $exists: true } } }, { $unset: 'source' },
];

export async function listPlaza(cursor?: string) {
  const filter = cursor === undefined ? {} : { version: { $lt: objectId.parse(cursor) } };
  const rows = await (await plazaCollection()).aggregate<Pick<CanvasPublication, '_id' | 'title' | 'version' | 'coverUrl' | 'result'>>([
    { $match: filter }, { $sort: { version: -1 } }, { $project: { title: 1, coverUrl: 1, version: 1, result: 1 } }, ...liveSource, { $limit: 25 },
  ]).toArray();
  const items = rows.slice(0, 24).map(row => ({ id: row._id.toHexString(), title: row.title, coverUrl: row.coverUrl, result: row.result }));
  return { items, cursor: rows.length > 24 ? rows[23].version.toHexString() : undefined };
}

// Share crawlers only need the public listing, never the saved graph.
export async function readPlazaPreview(id: string) {
  const parsed = objectId.safeParse(id);
  if (!parsed.success) return null;
  return (await plazaCollection()).aggregate<Pick<CanvasPublication, 'title' | 'description' | 'coverUrl'>>([
    { $match: { _id: parsed.data } },
    { $project: { title: 1, description: 1, coverUrl: { $cond: [{ $eq: ['$result.kind', 'image'] }, '$result.url', '$coverUrl'] } } },
    ...liveSource,
  ]).next();
}

// One lightweight query for the homepage, independent of gallery pagination.
export async function listFeaturedPreviews(ids: string[]) {
  const rows = await (await plazaCollection()).aggregate<{ _id: ObjectId; image: string }>([
    { $match: { _id: { $in: ids.map(id => objectId.parse(id)) } } },
    { $project: { image: { $cond: [{ $eq: ['$result.kind', 'image'] }, '$result.url', '$coverUrl'] } } },
    ...liveSource,
  ]).toArray();
  return new Map(rows.map(row => [row._id.toHexString(), row.image]));
}

// Batch lookup for related guides and sitemap; never link removed or private canvases.
export async function publishedPlazaIds(ids: string[]) {
  const rows = await (await plazaCollection()).aggregate<Pick<CanvasPublication, '_id'>>([
    { $match: { _id: { $in: ids.map(id => objectId.parse(id)) } } },
    { $project: { _id: 1 } }, ...liveSource,
  ]).toArray();
  return new Set(rows.map(row => row._id.toHexString()));
}

export async function readPublication(id: string) {
  return (await plazaCollection()).aggregate<CanvasPublication>([{ $match: { _id: objectId.parse(id) } }, ...liveSource]).next();
}

export function plazaDetail(post: CanvasPublication) {
  const view = revisionViewFromGraph(1, 1, post.graph);
  for (const group of view.groups) group.collapsed = false;
  for (const node of view.nodes) {
    const media = node.id === post.resultId ? post.result : node.id === post.coverId ? { kind: 'image' as const, url: post.coverUrl } : null;
    if (!media || !node.data) continue;
    if (media.kind === 'image') node.imageUrl = media.url;
    if (node.type === 'media') node.data.mediaUrl = media.url;
    else Object.assign(node.data, { outputKind: media.kind, outputUrl: media.url });
  }
  return { id: post._id.toHexString(), version: post.version.toHexString(), title: post.title, description: post.description, result: post.result, view };
}

export async function copyPublication(user: string, post: CanvasPublication | null, version: string, create = createCanvasProject) {
  if (!post || post.version.toHexString() !== version) throw Error('Publication changed');
  return (await create(user, post.graph))._id.toHexString();
}
