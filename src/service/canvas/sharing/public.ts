import { randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { canvasProjectsCollection } from '@/dao/canvas';
import type { CanvasProject, CanvasNodeData } from '@/model/canvas';
import { canvasGroupsForProject } from '../core/groups';
import { fields, protectedParams } from '../core/scdl/codec';
import { createCanvasProject } from '../use-cases/projects';

// Use the existing indexed project ID, but require the current random key on every read.
export function publicFilter(token: string) {
  const match = typeof token === 'string' && /^([a-f0-9]{24})-([a-f0-9]{32})$/.exec(token);
  return match ? { _id: new ObjectId(match[1]), publicLinkKey: match[2] } : null;
}

export async function managePublicLink(owner: string, id: string, action: 'get' | 'enable' | 'disable', projects = canvasProjectsCollection) {
  if (typeof id !== 'string' || !ObjectId.isValid(id)) throw Error('Invalid canvas');
  const collection = await projects();
  const filter = { _id: new ObjectId(id), clerkUserId: owner };
  if (action === 'enable') {
    await collection.updateOne({ ...filter, publicLinkKey: { $exists: false } }, { $set: { publicLinkKey: randomBytes(16).toString('hex') } });
  } else if (action === 'disable') {
    await collection.updateOne(filter, { $unset: { publicLinkKey: '' } });
  }
  const project = await collection.findOne(filter, { projection: { publicLinkKey: 1 } });
  if (!project) throw Error('Canvas unavailable');
  return project.publicLinkKey ? `/share/canvas/${project._id}-${project.publicLinkKey}` : null;
}

// Tool settings can nest resource references inside timelines and director parameters.
const privateField = /(?:urls?|uris?|fileName|base64|assetIds?|characterIds?|productIds?|voiceIds?|voicePreset|blueprintIds?|jobIds?|userIds?|uploadIds?|blobIds?|planDraft|planStage|planResult|planProgress|planMessage|savedBlueprint|lastError|thumbnail|preview|motionArtwork|motionScene)$/i;
export function cleanSettings(value: unknown): unknown {
  if (typeof value === 'string' && /^(?:https?:\/\/|blob:|data:)/i.test(value.trim())) return undefined;
  if (Array.isArray(value)) return value.map(cleanSettings).filter(item => item !== undefined);
  if (!value || typeof value !== 'object') return value;
  const entries: [string, unknown][] = [];
  for (const [key, item] of Object.entries(value)) {
    if (protectedParams.has(key) || privateField.test(key) || /secret|token|password|credential|api.?key|authorization|grant|cookie|session|messages|chatHistory|conversation/i.test(key)) continue;
    const cleaned = cleanSettings(item);
    if (cleaned !== undefined) entries.push([key, cleaned]);
  }
  return Object.fromEntries(entries);
}

type Source = Pick<CanvasProject, 'title' | 'nodes' | 'edges' | 'groups'>;
export function publicGraph(project: Source, mode: 'view' | 'copy') {
  const nodes = project.nodes.map(({ id, type, position, data }) => {
    const setup: CanvasNodeData = Object.fromEntries(Object.entries(data).filter(([key]) =>
      fields.has(key) && !['characterId', 'fileName', 'mediaUrl', 'toolParams', 'settings'].includes(key)));
    if (data.toolParams) setup.toolParams = cleanSettings(data.toolParams) as CanvasNodeData['toolParams'];
    if (data.settings?.vars) setup.settings = { vars: cleanSettings(data.settings.vars) as Record<string, string> };
    if (mode === 'view') {
      if (data.mediaUrl && /^https?:\/\//i.test(data.mediaUrl)) setup.mediaUrl = data.mediaUrl;
      if (data.outputUrl && /^https?:\/\//i.test(data.outputUrl)) {
        setup.outputUrl = data.outputUrl;
        setup.outputKind = data.outputKind;
      }
    }
    return { id, type, position, data: setup };
  });
  const groups = canvasGroupsForProject(project.nodes, project.groups).map(group => {
    const params = { ...group.params };
    delete params.characterId;
    return group.params ? { ...group, params } : group;
  });
  return { title: project.title, nodes, edges: project.edges, groups };
}

export async function readPublicCanvas(token: string, projects = canvasProjectsCollection) {
  const filter = publicFilter(token);
  if (!filter) return null;
  return (await projects()).findOne(filter, { projection: { title: 1, nodes: 1, edges: 1, groups: 1, clerkUserId: 1 } });
}

export async function copyPublicCanvas(userId: string, token: string, read = readPublicCanvas, create = createCanvasProject) {
  const source = await read(token);
  if (!source) return null;
  const project = await create(userId, publicGraph(source, 'copy'));
  return project._id.toHexString();
}
