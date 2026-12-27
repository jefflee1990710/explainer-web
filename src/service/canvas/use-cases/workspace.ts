import { messageThreadFilter } from '@/service/canvas-agent/thread-scope';
// Loads what the /app/canvas editor needs when it opens: the canvas (migrated), the model
// catalog, library assets, the user's canvases, and the agent chat history.

import type { CanvasProject } from "@/model/canvas";
import { ObjectId } from 'mongodb';
import { canvasAgentMessagesCollection, canvasProjectsCollection, charactersCollection } from '@/dao';
import type { CanvasLibraryAssetsResult } from '@/model/canvas-dto';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { serializeCanvasAgentMessage } from '@/service/canvas-agent/history';
import { getCanvasModelCatalog } from "@/service/canvas/catalog/model-catalog";
import {
  CANVAS_STARTER_TEMPLATES,
  instantiateCanvasTemplate,
  isCanvasStarterTemplateId,
} from "@/service/canvas/core/templates";
import { ensureSettingsNodes } from "@/service/canvas/legacy/explainer-settings-migrate";
import { isGpuCanvasTemplateId } from "@/service/comfy/gpu-features";
import {
  createCanvasProject,
  getCanvasProject,
  characterLibraryImages,
  listCanvasProjects,
} from "@/service/canvas/use-cases/projects";

// Creates a canvas from a starter template id. Returns its id, or undefined for an unknown id.
export async function createCanvasFromStarterTemplate(
  clerkUserId: string,
  templateId: string | undefined,
  locale: string,
): Promise<string | undefined> {
  if (!isCanvasStarterTemplateId(templateId) || isGpuCanvasTemplateId(templateId)) return undefined;
  const tpl = CANVAS_STARTER_TEMPLATES.find((t) => t.id === templateId);
  const { nodes, edges } = instantiateCanvasTemplate(templateId);
  const templateTitle = tpl && (locale === "zh-Hant" ? tpl.name["zh-Hant"] : tpl.name.en);
  const created = await createCanvasProject(clerkUserId, {
    title: templateTitle ?? "Template Canvas",
    nodes,
    edges,
  });
  return created._id.toHexString();
}

// Migrate older groups only after checking access.
export async function openCanvasProject(clerkUserId: string, requestedId: string) {
  const loadedProject = await getCanvasProject(clerkUserId, requestedId);
  return loadedProject ? ensureSettingsNodes(loadedProject) : null;
}

export function referencedCharacterIds(project: CanvasProject) {
  const ids = new Set<string>();
  function add(value: unknown) {
    if (typeof value === 'string' && ObjectId.isValid(value.trim())) ids.add(value.trim().toLowerCase());
  }
  for (const { data } of project.nodes) {
    add(data.characterId);
    add(data.toolParams?.characterId);
  }
  for (const group of project.groups ?? []) add(group.params?.characterId);
  return Array.from(ids, id => new ObjectId(id));
}

// Keep director selectors populated even for references older than the library limit.
async function initialAssets(clerkUserId: string, project: CanvasProject): Promise<CanvasLibraryAssetsResult> {
  const assets: CanvasLibraryAssetsResult = { characters: [], characterOptions: [], outfits: [], products: [], recentOutputs: [] };
  const ids = referencedCharacterIds(project);
  if (!ids.length) return assets;
  const characters = await charactersCollection();
  const docs = await characters.find({ clerkUserId, _id: { $in: ids } }, { projection: {
    name: 1, defaultVersionId: 1, updatedAt: 1, createdAt: 1, 'versions.id': 1, 'versions.status': 1,
    'versions.portraitUrl': 1, 'versions.profileUrl': 1, 'versions.blueprintUrl': 1,
  } }).toArray();
  for (const doc of docs) {
    const id = doc._id.toHexString();
    const name = doc.name || 'Character';
    const images = characterLibraryImages(doc);
    assets.characterOptions.push({ id, name, ...images });
    const url = images?.previewUrl;
    if (url) assets.characters.push({
      id, name, source: 'character', mediaKind: 'image', url, thumbnailUrl: url,
      portraitUrl: images.portraitUrl, fullBodyUrl: images.fullBodyUrl,
      createdAt: (doc.updatedAt ?? doc.createdAt ?? new Date()).toISOString(),
    });
  }
  return assets;
}

const PAGE_SIZE = 20;
type AgentCursor = { id: string; createdAt: string };

// Call only after membership is established. Equal timestamps are ordered by document id.
export async function readAgentPage(clerkUserId: string, canvasId: ObjectId, before?: AgentCursor, messages = canvasAgentMessagesCollection, threadId?: string) {
  const collection = await messages();
  const createdAt = before && new Date(before.createdAt);
  const rows = await collection.find({
    clerkUserId, canvasId, ...messageThreadFilter(threadId),
    ...(before && createdAt ? { $or: [
      { createdAt: { $lt: createdAt } },
      { createdAt, _id: { $lt: new ObjectId(before.id) } },
    ] } : {}),
  }, { projection: { memory: 0 } }).sort({ createdAt: -1, _id: -1 }).limit(PAGE_SIZE + 1).toArray();
  return { hasMore: rows.length > PAGE_SIZE, messages: rows.slice(0, PAGE_SIZE).reverse().map(serializeCanvasAgentMessage) };
}

export async function loadOlderAgentMessages(clerkUserId: string, id: string, before: AgentCursor, threadId?: string) {
  if (typeof id !== 'string' || !ObjectId.isValid(id) || typeof before?.id !== 'string' || !ObjectId.isValid(before.id)
    || typeof before.createdAt !== 'string' || !Number.isFinite(Date.parse(before.createdAt))) throw new Error('Invalid history cursor');
  const canvasId = new ObjectId(id);
  const projects = await canvasProjectsCollection();
  const member = await projects.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) }, { projection: { _id: 1 } });
  if (!member) throw new Error('Canvas unavailable');
  return readAgentPage(clerkUserId, canvasId, before, undefined, threadId);
}

export async function loadCanvasWorkspaceData(clerkUserId: string, project: CanvasProject) {
  // openCanvasProject already checked membership for this request.
  const [catalog, assets, projects, agentPage] = await Promise.all([
    getCanvasModelCatalog(),
    initialAssets(clerkUserId, project),
    listCanvasProjects(clerkUserId),
    readAgentPage(clerkUserId, project._id),
  ]);
  return { catalog, assets, projects, agentPage };
}
