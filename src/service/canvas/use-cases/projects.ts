// Multi-project MongoDB CRUD and Scro library asset aggregation
// for the Interactive Node Canvas Editor (/app/canvas).

import { scheduleOperatorCanvasEmail } from '@/service/notify/operator-email';
import { updateCanvasWithHistory } from '@/dao/canvas-revisions';
import { authorizeResourceEdits } from '@/service/canvas/sharing/resources';
import { ownsCanvasResource } from '@/service/canvas/sharing/resource-records';
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  canvasFoldersCollection,
  canvasJobsCollection,
  canvasProjectsCollection,
  charactersCollection,
  productsCollection,
} from "@/dao";
import {
  type CanvasNode,
  type CanvasProject,
  type CanvasProjectListItem,
  type CanvasViewport,
  canvasEdgeSchema,
  canvasGroupSchema,
  canvasNodeSchema,
  canvasViewportSchema,
} from "@/model/canvas";
import type {
  CanvasLibraryAsset,
  CanvasLibraryAssetsResult,
  CanvasLibraryCharacterOption,
  CreateCanvasProjectInput,
  SaveCanvasProjectPatch,
} from "@/model/canvas-dto";
import type { Character } from "@/model/character";
import { listCustomWardrobeItems } from "@/service/character/custom-wardrobe";
import { mergeCanvasNodeSnapshots, restoreBusyNodesFromCompletedJobs } from "@/service/canvas/core/graph";
import { liftLegacyExplainerSettings } from "@/service/canvas/legacy/director-migrate";

import { canvasMemberFilter } from "@/service/canvas/sharing/access";

type ProjectDeps = { projects: typeof canvasProjectsCollection; jobs?: typeof canvasJobsCollection };
const projectDeps: ProjectDeps = { projects: canvasProjectsCollection };

export const DEFAULT_CANVAS_TITLE = "Untitled Canvas";
export const CANVAS_TITLE_MAX_LENGTH = 120;
export const DEFAULT_CANVAS_VIEWPORT: CanvasViewport = { x: 0, y: 0, zoom: 1 };

const nodesArraySchema = z.array(canvasNodeSchema);
const edgesArraySchema = z.array(canvasEdgeSchema);
const groupsArraySchema = z.array(canvasGroupSchema).max(200);

function normalizeCanvasTitle(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return DEFAULT_CANVAS_TITLE;
  return trimmed.slice(0, CANVAS_TITLE_MAX_LENGTH);
}

// Lists all canvas projects owned by the user, newest updated first.
export async function listCanvasProjects(
  clerkUserId: string,
  deps: ProjectDeps = projectDeps,
) {
  const projects = await deps.projects();
  // Both the dashboard and switcher need counts, never the full graphs.
  return projects.find<CanvasProjectListItem>(canvasMemberFilter(clerkUserId), {
    projection: { clerkUserId: 1, title: 1, thumbnailUrl: 1, folderId: 1, createdAt: 1, updatedAt: 1, nodeCount: { $size: { $ifNull: ['$nodes', []] } } },
  }).sort({ updatedAt: -1 }).toArray();
}

// Creates a new canvas project owned by `clerkUserId`.
export async function createCanvasProject(
  clerkUserId: string,
  input?: CreateCanvasProjectInput,
  deps: {
    projects: typeof canvasProjectsCollection;
    owns: typeof ownsCanvasResource;
    notifyCreated?: typeof scheduleOperatorCanvasEmail;
    recordCreation?: () => Promise<void>;
  } = {
    projects: canvasProjectsCollection, owns: ownsCanvasResource, notifyCreated: scheduleOperatorCanvasEmail,
    recordCreation: async () => {
      const { persistUxEvent } = await import('@/service/analytics/ux-tracker');
      await persistUxEvent({ event: 'canvas_created', category: 'editor', clerkUserId, path: '/app/canvas' });
    },
  },
): Promise<CanvasProject> {
  const projects = await deps.projects();
  const now = new Date();
  const nodes = input?.nodes ? nodesArraySchema.parse(input.nodes) : [];
  const edges = input?.edges ? edgesArraySchema.parse(input.edges) : [];
  const viewport = input?.viewport
    ? canvasViewportSchema.parse(input.viewport)
    : { ...DEFAULT_CANVAS_VIEWPORT };

  let folderId: ObjectId | undefined;
  if (input?.folderId && ObjectId.isValid(input.folderId)) {
    const owned = await (await canvasFoldersCollection()).findOne({
      _id: new ObjectId(input.folderId),
      clerkUserId,
    });
    if (owned) folderId = owned._id;
  }

  const doc: CanvasProject = {
    _id: new ObjectId(),
    clerkUserId,
    title: normalizeCanvasTitle(input?.title),
    ...(input?.thumbnailUrl?.trim()
      ? { thumbnailUrl: input.thumbnailUrl.trim() }
      : {}),
    ...(folderId ? { folderId } : {}),
    viewport,
    nodes,
    edges,
    ...(input?.groups ? { groups: groupsArraySchema.parse(input.groups) } : {}),
    resourceGrants: await authorizeResourceEdits([], nodes, [], clerkUserId, deps.owns),
    createdAt: now,
    updatedAt: now,
  };

  await projects.insertOne(doc);
  // Notify only after persistence; reopening an existing canvas stays quiet.
  await deps.notifyCreated?.(doc);
  await deps.recordCreation?.().catch(() => undefined);
  return doc;
}

// A stale link must never silently open another project.
export async function getCanvasProject(
  clerkUserId: string,
  canvasId: string,
  deps: ProjectDeps = projectDeps,
): Promise<CanvasProject | null> {
  if (!ObjectId.isValid(canvasId)) return null;
  const projects = await deps.projects();
  const project = await projects.findOne({ _id: new ObjectId(canvasId), ...canvasMemberFilter(clerkUserId) });
  if (!project) return null;
  const nodes = await hydrateCanvasRefundReceipts(project._id, project.nodes, deps.jobs);
  return nodes === project.nodes ? project : { ...project, nodes };
}

// Call only after canvas membership is verified. Receipts stay out of editable/persisted node schemas.
async function hydrateCanvasRefundReceipts(
  canvasId: ObjectId,
  nodes: CanvasNode[],
  jobsCollection: typeof canvasJobsCollection = canvasJobsCollection,
): Promise<CanvasNode[]> {
  const ids = nodes.flatMap(node => node.data.status === 'failed' && /^[a-f0-9]{24}$/i.test(node.data.lastJobId ?? '')
    ? [new ObjectId(node.data.lastJobId)] : []);
  if (!ids.length) return nodes;
  const jobs = await (await jobsCollection()).find({ _id: { $in: ids }, canvasId, status: 'failed' }, {
    projection: { nodeId: 1, status: 1, chargedUsd: 1, refundedUsd: 1 },
  }).toArray();
  const byId = new Map(jobs.map(job => [job._id.toHexString(), job]));
  return nodes.map(node => {
    const data = { ...node.data };
    // Always discard any cached/client receipt before looking up the authoritative job.
    delete data.lastRefundJobId;
    delete data.lastRefundedUsd;
    const job = byId.get(data.lastJobId ?? '');
    if (data.status === 'failed' && job?.status === 'failed' && job.nodeId === node.id) {
      data.lastCostUsd = job.chargedUsd;
      if (job.refundedUsd !== undefined && Number.isFinite(job.refundedUsd) && job.refundedUsd >= 0) {
        data.lastRefundJobId = job._id.toHexString();
        data.lastRefundedUsd = job.refundedUsd;
      }
    }
    return { ...node, data };
  });
}

// Saves partial updates (title, nodes, edges, groups, viewport, thumbnailUrl) to an owned canvas.
// A stale canvas snapshot can save a finished job back to Running, or put the previous
// file on a node whose job already finished. Use that job's file.
export async function healFinishedCanvasRuns(
  clerkUserId: string,
  canvasId: ObjectId,
  nodes: CanvasNode[],
): Promise<CanvasNode[]> {
  const jobIds = nodes.flatMap((node) => {
    const jobId = node.data.lastJobId;
    return node.type === "model" && jobId && ObjectId.isValid(jobId) ? [new ObjectId(jobId)] : [];
  });
  if (jobIds.length === 0) return nodes;

  const projects = await canvasProjectsCollection();
  if (!await projects.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) })) return nodes;
  nodes = await hydrateCanvasRefundReceipts(canvasId, nodes);
  const jobsCol = await canvasJobsCollection();
  const jobs = await jobsCol
    .find({ _id: { $in: jobIds }, canvasId, status: "completed" })
    .toArray();
  const healed = restoreBusyNodesFromCompletedJobs(
    nodes,
    jobs.map((job) => ({
      id: job._id.toHexString(),
      nodeId: job.nodeId,
      outputUrl: job.outputUrl,
      outputKind: job.outputKind,
      motionArtwork: job.motionArtwork,
      chargedUsd: job.chargedUsd,
    })),
  );
  if (healed.restoredIds.length === 0) return nodes;

  const now = new Date();
  let result = nodes;
  for (const nodeId of healed.restoredIds) {
    const node = healed.nodes.find((item) => item.id === nodeId);
    if (!node?.data.outputUrl || !node.data.lastJobId) continue;
    const updated = await updateCanvasWithHistory(
      {
        _id: canvasId,
        ...canvasMemberFilter(clerkUserId),
        nodes: {
          $elemMatch: {
            id: nodeId,
            "data.lastJobId": node.data.lastJobId,
            $or: [
              { "data.status": { $in: ["queued", "running"] } },
              { "data.outputUrl": { $ne: node.data.outputUrl } },
              ...(node.data.motionArtwork ? [{ "data.motionArtwork": { $exists: false } }] : []),
            ],
          },
        },
      },
      {
        $set: {
          "nodes.$.data.status": "completed",
          "nodes.$.data.outputUrl": node.data.outputUrl,
          ...(node.data.motionArtwork ? { "nodes.$.data.motionArtwork": node.data.motionArtwork } : {}),
          ...(node.data.outputKind ? { "nodes.$.data.outputKind": node.data.outputKind } : {}),
          ...(node.data.lastCostUsd !== undefined ? { "nodes.$.data.lastCostUsd": node.data.lastCostUsd } : {}),
          updatedAt: now,
        },
        $unset: {
          "nodes.$.data.lastError": "",
          ...(node.data.motionArtwork ? {} : { "nodes.$.data.motionArtwork": "" }),
          ...(node.data.staleOutputUrl ? {} : { "nodes.$.data.staleOutputUrl": "" }),
        },
      },
      clerkUserId, 'generation',
    );
    if (updated) {
      result = result.map((item) => (item.id === nodeId ? node : item));
    }
  }
  return result;
}

// Saves partial updates (title, nodes, edges, groups, viewport, thumbnailUrl) to an owned canvas.
export async function saveCanvasProject(
  clerkUserId: string,
  canvasId: string,
  patch: SaveCanvasProjectPatch,
  deps: ProjectDeps = projectDeps,
  expectedUpdatedAt?: Date,
): Promise<CanvasProject | null> {
  if (!ObjectId.isValid(canvasId)) {
    return null;
  }

  const projects = await deps.projects();
  const save = (filter: import('mongodb').Filter<CanvasProject>, update: import('mongodb').UpdateFilter<CanvasProject>) =>
    deps === projectDeps
      ? updateCanvasWithHistory(filter, update, clerkUserId, 'manual')
      : projects.findOneAndUpdate(filter, update, { returnDocument: 'after' });
  const canvasObjectId = new ObjectId(canvasId);
  const current = await projects.findOne({ _id: canvasObjectId, ...canvasMemberFilter(clerkUserId) });
  if (!current) return null;
  // Shared graphs require a three-way delta; full snapshots can erase another editor's changes.
  if ((current.editorUserIds?.length || current.clerkUserId !== clerkUserId) &&
      (patch.nodes !== undefined || patch.edges !== undefined || patch.groups !== undefined)) return null;
  const setFields: Partial<CanvasProject> = {
    updatedAt: new Date(),
  };

  if (patch.title !== undefined) {
    setFields.title = normalizeCanvasTitle(patch.title);
  }
  if (patch.edges !== undefined) {
    setFields.edges = edgesArraySchema.parse(patch.edges);
  }
  if (patch.groups !== undefined) {
    setFields.groups = groupsArraySchema.parse(patch.groups);
  }
  if (patch.viewport !== undefined && !current.editorUserIds?.length && current.clerkUserId === clerkUserId) {
    setFields.viewport = canvasViewportSchema.parse(patch.viewport);
  }
  if (patch.thumbnailUrl !== undefined && patch.thumbnailUrl.trim()) {
    setFields.thumbnailUrl = patch.thumbnailUrl.trim();
  }

  if (patch.nodes === undefined) {
    const saved = await save(
      { _id: canvasObjectId, ...canvasMemberFilter(clerkUserId),
        // A concurrent first acceptance must not turn a private snapshot write into a shared overwrite.
        ...((patch.edges !== undefined || patch.groups !== undefined || patch.viewport !== undefined)
          ? { editorUserIds: current.editorUserIds ?? { $exists: false } } : {}) },
      { $set: setFields },
    );
    if (!saved) return null;
    const nodes = await healFinishedCanvasRuns(clerkUserId, canvasObjectId, saved.nodes);
    return nodes === saved.nodes ? saved : { ...saved, nodes };
  }

  // A tab opened before settings kinds still sends `explainerSettings`; convert it before the schema drops it.
  const parsedNodes = nodesArraySchema.parse(liftLegacyExplainerSettings(patch.nodes as CanvasNode[]));

  // Optimistic CAS on `updatedAt` so a concurrent worker write (new `lastJobId` / `status` / `outputUrl`)
  // between `findOne` and `findOneAndUpdate` is re-merged instead of overwritten.
  let saved: CanvasProject | null = null;
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const existing = await projects.findOne(
      { _id: canvasObjectId, ...canvasMemberFilter(clerkUserId) },
      { projection: { nodes: 1, updatedAt: 1, resourceGrants: 1 } },
    );
    if (!existing || (expectedUpdatedAt && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime())) return null;

    const mergedNodes = mergeCanvasNodeSnapshots(existing.nodes, parsedNodes);
    const attemptSet: Partial<CanvasProject> = {
      ...setFields,
      nodes: mergedNodes,
      resourceGrants: await authorizeResourceEdits(existing.nodes, mergedNodes, existing.resourceGrants ?? [], clerkUserId, ownsCanvasResource),
      updatedAt: new Date(),
    };
    const filter = { _id: canvasObjectId, ...canvasMemberFilter(clerkUserId), editorUserIds: current.editorUserIds ?? { $exists: false }, updatedAt: existing.updatedAt, nodes: existing.nodes };

    saved = await save(filter, { $set: attemptSet });
    if (saved) break;
  }

  if (!saved) return null;
  const nodes = await healFinishedCanvasRuns(clerkUserId, canvasObjectId, saved.nodes);
  return nodes === saved.nodes ? saved : { ...saved, nodes };
}

// Deletes an owned canvas project. Execution audit records in `canvas_jobs` are preserved.
export async function deleteCanvasProject(
  clerkUserId: string,
  canvasId: string,
  deps: ProjectDeps = projectDeps,
): Promise<{ deleted: boolean }> {
  if (!ObjectId.isValid(canvasId)) {
    return { deleted: false };
  }
  const projects = await deps.projects();
  const result = await projects.deleteOne({
    _id: new ObjectId(canvasId),
    clerkUserId,
  });
  return { deleted: result.deletedCount === 1 };
}

export type CharacterLibraryImages = {
  previewUrl?: string;
  portraitUrl?: string;
  fullBodyUrl?: string;
};

function versionLibraryImages(version?: {
  portraitUrl?: string;
  profileUrl?: string;
  blueprintUrl?: string;
}): CharacterLibraryImages | undefined {
  const portraitUrl = version?.portraitUrl?.trim() || undefined;
  const fullBodyUrl = version?.profileUrl?.trim() || undefined;
  const blueprintUrl = version?.blueprintUrl?.trim() || undefined;
  const previewUrl = fullBodyUrl || blueprintUrl || portraitUrl;
  if (!previewUrl) return undefined;
  return {
    previewUrl,
    ...(portraitUrl ? { portraitUrl } : {}),
    ...(fullBodyUrl ? { fullBodyUrl } : {}),
  };
}

// Face and full-body stills from the same version. Prefer a version that has both.
export function characterLibraryImages(character: Pick<Character, "versions" | "defaultVersionId">): CharacterLibraryImages | undefined {
  const versions = character.versions ?? [];
  const ordered: Character["versions"] = [];
  const seen = new Set<string>();
  const push = (version?: Character["versions"][number]) => {
    if (!version) return;
    const key = version.id.toHexString();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(version);
  };
  if (character.defaultVersionId) {
    push(versions.find((version) => version.id.equals(character.defaultVersionId!)));
  }
  for (let i = versions.length - 1; i >= 0; i -= 1) {
    if (versions[i]?.status === "completed") push(versions[i]);
  }
  for (let i = versions.length - 1; i >= 0; i -= 1) push(versions[i]);

  const images = ordered.map(versionLibraryImages);
  return images.find((item) => item?.portraitUrl && item.fullBodyUrl) ?? images.find(Boolean);
}

// Aggregates the user's Scro Characters, Products, and recent completed Canvas outputs
// for drag-and-drop placement from the Assets drawer.
export async function listCanvasLibraryAssets(
  clerkUserId: string,
): Promise<CanvasLibraryAssetsResult> {
  const [charactersCol, productsCol, jobsCol, wardrobeItems] = await Promise.all([
    charactersCollection(),
    productsCollection(),
    canvasJobsCollection(),
    listCustomWardrobeItems(clerkUserId),
  ]);

  const [characterDocs, productDocs, recentJobs] = await Promise.all([
    charactersCol.find({ clerkUserId }).sort({ updatedAt: -1 }).limit(50).toArray(),
    productsCol.find({ clerkUserId }).sort({ updatedAt: -1 }).limit(50).toArray(),
    jobsCol
      .find({
        clerkUserId,
        status: "completed",
        outputUrl: { $exists: true, $ne: "" },
      })
      .sort({ updatedAt: -1 })
      .limit(30)
      .toArray(),
  ]);

  const characters: CanvasLibraryAsset[] = [];
  const outfits: CanvasLibraryAsset[] = [];
  const characterOptions: CanvasLibraryCharacterOption[] = [];
  for (const doc of characterDocs) {
    const character = doc as Character;
    if (!character._id) continue;
    const images = characterLibraryImages(character);
    const id = character._id.toHexString();
    const name = character.name || "Character";
    characterOptions.push({
      id,
      name,
      ...(images?.previewUrl ? { previewUrl: images.previewUrl } : {}),
      ...(images?.portraitUrl ? { portraitUrl: images.portraitUrl } : {}),
      ...(images?.fullBodyUrl ? { fullBodyUrl: images.fullBodyUrl } : {}),
    });
    const url = images?.previewUrl;
    if (url) {
      characters.push({
        id,
        source: "character",
        name,
        mediaKind: "image",
        url,
        thumbnailUrl: url,
        ...(images?.portraitUrl ? { portraitUrl: images.portraitUrl } : {}),
        ...(images?.fullBodyUrl ? { fullBodyUrl: images.fullBodyUrl } : {}),
        createdAt: (character.updatedAt ?? character.createdAt ?? new Date()).toISOString(),
      });
    }
    for (const preset of character.presets ?? []) {
      const version = character.versions.find((item) => item.id.equals(preset.versionId));
      const lookUrl = version?.portraitUrl || version?.profileUrl || version?.blueprintUrl;
      if (!version || version.status !== "completed" || !lookUrl) continue;
      outfits.push({
        id: `outfit-${id}-${preset.id.toHexString()}`,
        source: "outfit",
        name: `${name} · ${preset.name}`,
        mediaKind: "image",
        url: lookUrl,
        thumbnailUrl: lookUrl,
        createdAt: preset.createdAt.toISOString(),
        outfitPart: "look",
        outfitPrompt: version.editInstruction || preset.name,
        characterId: id,
      });
    }
  }

  for (const item of wardrobeItems) {
    const url = item.previewImageUrl || item.referenceImageUrl;
    if (!url) continue;
    outfits.push({
      id: `wardrobe-${item.id}`,
      source: "outfit",
      name: item.nameZh || item.name,
      mediaKind: "image",
      url,
      thumbnailUrl: url,
      createdAt: item.createdAt,
      outfitPart: item.part,
      outfitPrompt: item.prompt,
    });
  }

  const products: CanvasLibraryAsset[] = [];
  for (const doc of productDocs) {
    if (!doc._id) continue;
    const url = doc.blueprintUrl?.trim() || doc.referenceImageUrls?.[0]?.trim();
    if (!url) continue;
    products.push({
      id: doc._id.toHexString(),
      source: "product",
      name: doc.name || "Product",
      mediaKind: "image",
      url,
      thumbnailUrl: url,
      createdAt: (doc.updatedAt ?? doc.createdAt ?? new Date()).toISOString(),
    });
  }

  const recentOutputs: CanvasLibraryAsset[] = [];
  for (const job of recentJobs) {
    const url = job.outputUrl?.trim();
    if (!url || job.outputKind === "text") continue;
    const mediaKind =
      job.outputKind === "video"
        ? "video"
        : job.outputKind === "audio"
          ? "audio"
          : "image";
    recentOutputs.push({
      id: job._id.toHexString(),
      source: "canvas_output",
      name: job.providerModelId || job.modelId,
      mediaKind,
      url,
      ...(mediaKind === "image" ? { thumbnailUrl: url } : {}),
      createdAt: job.updatedAt.toISOString(),
    });
  }

  return { characters, outfits, products, recentOutputs, characterOptions };
}
