"use server";

import { canvasIssueKey } from '@/service/canvas/core/execution-issue';

// Thin authenticated Next.js Server Actions for the Interactive Node Canvas Editor (/app/canvas).
// Delegates all domain rules, persistence, and worker polling to `src/service/canvas/*`.

import { revalidatePath } from "next/cache";
import type {
  CanvasEdge,
  CanvasNode,
  CanvasViewport,
} from "@/model/canvas";
import type {
  CanvasFlowRunDto,
  CanvasFolderDto,
  CanvasProjectDto,
  CreateCanvasProjectInput,
  SaveCanvasProjectPatch,
} from "@/model/canvas-dto";
import {
  serializeCanvasFlowRun,
  serializeCanvasJob,
  serializeCanvasNodes,
  serializeCanvasProject,
} from "@/presentation/serialize/canvas";
import { requireAppUser } from "@/service/auth";
import { recordCanvasOpen } from "@/service/canvas/use-cases/recent-canvases";
import { createCanvasFromStarterTemplate } from "@/service/canvas/use-cases/workspace";
import { getRequestLocale } from "@/util/i18n/request-locale";
import { generateCanvasCharacterOutfit } from "@/service/canvas/use-cases/character-outfit";
import { saveCanvasCharacterBlueprint } from "@/service/canvas/use-cases/save-character-blueprint";
import { toPublicCharacter, type PublicCharacter } from "@/presentation/serialize";
import type { SubmitCanvasNodeJobErrorCode } from "@/service/canvas/execution/executor";
import {
  createCanvasFolder,
  deleteCanvasFolder,
  listCanvasFolders,
  moveCanvasToFolder,
  renameCanvasFolder,
  serializeCanvasFolder,
} from "@/service/canvas/use-cases/folders";
import {
  type UploadCanvasMediaResult,
  uploadCanvasMediaFromFormData,
  prepareCanvasMediaUpload,
  finishCanvasMediaUpload,
} from "@/service/canvas/use-cases/media-upload";
import {
  type CanvasModelSpec,
  getCanvasModelCatalog,
} from "@/service/canvas/catalog/model-catalog";
import {
  createCanvasProject,
  deleteCanvasProject,
  saveCanvasProject,
} from "@/service/canvas/use-cases/projects";
import {
  pollCanvasFlowForClient,
  pollCanvasJobsForClient,
  runCanvasFlowWithPreSave,
  runCanvasNodeWithPreSave,
} from "@/service/canvas/execution/runtime";
import { stopCanvasFlowRun } from "@/service/canvas/execution/worker-runner";

export type UploadCanvasMediaActionResult = UploadCanvasMediaResult;

export type RunCanvasNodeActionInput = {
  outdatedInputs?: import('@/service/canvas/core/upstream').OutdatedInputs;
  finalizeDraft?: { jobId: string; confirmedUsd: number };
  canvasId: string;
  nodeId: string;
  flowRunId?: string;
  // Optional latest client graph snapshot so clicking Run immediately after editing
  // persists the latest prompt/edges before executing.
  before?: import('@/model/canvas-agent').CanvasAgentGraph;
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  viewport?: CanvasViewport;
};

type CanvasJobDto = ReturnType<typeof serializeCanvasJob>;

export type RunCanvasNodeActionResult =
  | {
      ok: true;
      job: CanvasJobDto;
      creditUsd: number;
    }
  | {
      // A wired upstream node is still running; a flow run waits for it, then runs this node.
      ok: true;
      waitingForUpstream: true;
      activeFlowRun: CanvasFlowRunDto;
      creditUsd: number;
    }
  | {
      ok: false;
      code: SubmitCanvasNodeJobErrorCode;
      error: string;
      creditUsd?: number;
      requiredUsd?: number;
      availableUsd?: number;
      missingRequiredFields?: string[];
      missingUpstreamNodeIds?: string[];
      job?: CanvasJobDto;
    };

export type PollCanvasJobsActionResult = {
  jobs: ReturnType<typeof serializeCanvasJob>[];
  creditUsd: number;
};

export async function recordCanvasOpenAction(canvasId: string): Promise<void> {
  const user = await requireAppUser();
  await recordCanvasOpen(user.clerkUserId, canvasId);
}

// Dashboard clicks create explicitly, never as a side effect of loading a template URL.
export async function createCanvasStarterAction(templateId: string) {
  const user = await requireAppUser();
  return createCanvasFromStarterTemplate(user.clerkUserId, templateId, await getRequestLocale());
}

// Creates a new Canvas project owned by the signed-in user.
export async function createCanvasProjectAction(
  input?: CreateCanvasProjectInput,
): Promise<{ project: CanvasProjectDto }> {
  const user = await requireAppUser();
  const created = await createCanvasProject(user.clerkUserId, input);
  return { project: serializeCanvasProject(created) };
}

// Renames an owned Canvas project.
export async function renameCanvasProjectAction(
  canvasId: string,
  title: string,
): Promise<{ ok: true; project: CanvasProjectDto } | { ok: false; error: string }> {
  const user = await requireAppUser();
  const updated = await saveCanvasProject(user.clerkUserId, canvasId, { title });
  if (!updated) {
    return { ok: false, error: "找不到畫布專案" };
  }
  return { ok: true, project: serializeCanvasProject(updated, user.clerkUserId) };
}

// Deletes an owned Canvas project.
export async function deleteCanvasProjectAction(
  canvasId: string,
): Promise<{ deleted: boolean }> {
  const user = await requireAppUser();
  return deleteCanvasProject(user.clerkUserId, canvasId);
}

export async function listCanvasFoldersAction(): Promise<CanvasFolderDto[]> {
  const user = await requireAppUser();
  const folders = await listCanvasFolders(user.clerkUserId);
  return folders.map(serializeCanvasFolder);
}

export async function createCanvasFolderAction(
  name: string,
): Promise<{ ok: true; folder: CanvasFolderDto } | { ok: false; error: string }> {
  const user = await requireAppUser();
  const created = await createCanvasFolder(user.clerkUserId, name);
  if (!created) return { ok: false, error: "資料夾名稱不能是空白" };
  return { ok: true, folder: serializeCanvasFolder(created) };
}

export async function renameCanvasFolderAction(
  folderId: string,
  name: string,
): Promise<{ ok: true; folder: CanvasFolderDto } | { ok: false; error: string }> {
  const user = await requireAppUser();
  const updated = await renameCanvasFolder(user.clerkUserId, folderId, name);
  if (!updated) return { ok: false, error: "找不到資料夾" };
  return { ok: true, folder: serializeCanvasFolder(updated) };
}

export async function deleteCanvasFolderAction(
  folderId: string,
): Promise<{ ok: boolean }> {
  const user = await requireAppUser();
  return { ok: await deleteCanvasFolder(user.clerkUserId, folderId) };
}

export async function moveCanvasToFolderAction(
  canvasId: string,
  folderId: string | null,
): Promise<{ ok: boolean }> {
  const user = await requireAppUser();
  return { ok: await moveCanvasToFolder(user.clerkUserId, canvasId, folderId) };
}

// Three-way save: stale tabs send intent relative to their acknowledged graph.
export async function saveCanvasEditorAction(canvasId:string, before: import('@/model/canvas-agent').CanvasAgentGraph, after:import('@/model/canvas-agent').CanvasAgentGraph, viewport:import('@/model/canvas').CanvasViewport,scdl=false,layoutFor?:string){
  const user=await requireAppUser();
  const {commitGraphEdit,editorGraphSchema}=await import('@/service/canvas/use-cases/graph-edit');
  const {graphDelta}=await import('@/service/canvas-agent/reconcile');
  const result=await commitGraphEdit(user.clerkUserId,canvasId,{delta:graphDelta(editorGraphSchema.parse(before),editorGraphSchema.parse(after)),viewport,layoutFor,...(scdl?{scdlBase:(await import('@/service/canvas/core/scdl/codec')).encodeScdl(before)}:{})});
  if(!result)return {ok:false as const};
  if (result.applied) await (await import('@/service/canvas/use-cases/notify-graph-saved')).notifyGraphSaved(result.project._id.toHexString());
  const {healFinishedCanvasRuns}=await import('@/service/canvas/use-cases/projects');
  const nodes=await healFinishedCanvasRuns(user.clerkUserId,result.project._id,result.project.nodes);
  return {ok:true as const,project:serializeCanvasProject({...result.project,nodes}, user.clerkUserId),conflicts:result.conflicts};
}

// Saves graph nodes, edges, viewport, title, or thumbnail for an owned Canvas project.
export async function saveCanvasProjectAction(
  canvasId: string,
  patch: SaveCanvasProjectPatch,
): Promise<{ ok: true; project: CanvasProjectDto } | { ok: false; error: string }> {
  const user = await requireAppUser();
  const updated = await saveCanvasProject(user.clerkUserId, canvasId, patch);
  if (!updated) {
    return { ok: false, error: "找不到畫布專案" };
  }
  return { ok: true, project: serializeCanvasProject(updated, user.clerkUserId) };
}

// Validates local file upload (<= 15 MB, strict MIME allowlist) and persists to Vercel Blob.
export async function uploadCanvasMediaAction(
  formData: FormData,
): Promise<UploadCanvasMediaActionResult> {
  const user = await requireAppUser();
  return uploadCanvasMediaFromFormData(user.clerkUserId, formData);
}

// Mints a short-lived Blob client token for a validated upload path.
export async function prepareCanvasMediaUploadAction(input: {
  contentType: string;
  size: number;
  fileName: string;
}) {
  const user = await requireAppUser();
  return prepareCanvasMediaUpload(user.clerkUserId, input);
}

// Confirms the uploaded Blob belongs to the signed-in user and returns media metadata.
export async function finishCanvasMediaUploadAction(input: {
  url: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}): Promise<UploadCanvasMediaActionResult> {
  const user = await requireAppUser();
  return finishCanvasMediaUpload(user.clerkUserId, input);
}

// Only these interactive actions may create and redeem a camera snapshot quote.
export async function quoteReframe(input: import('@/service/canvas/use-cases/reframe-quote').ReframeInput) {
  const user = await requireAppUser();
  const { reframeService } = await import('@/service/canvas/use-cases/reframe-quote');
  return reframeService().quote(user.clerkUserId, input);
}

export async function confirmReframe(quoteId: string) {
  const user = await requireAppUser();
  const { reframeService } = await import('@/service/canvas/use-cases/reframe-quote');
  return reframeService().confirm(user.clerkUserId, quoteId);
}

// Executes a single model node (deducting USD credit, persisting sync outputs, or queueing async jobs).
export async function runCanvasNodeAction(
  input: RunCanvasNodeActionInput,
): Promise<RunCanvasNodeActionResult> {
  const user = await requireAppUser();
  const result = await runCanvasNodeWithPreSave({
    outdatedInputs: input.outdatedInputs,
    finalizeDraft: input.finalizeDraft,
    clerkUserId: user.clerkUserId,
    canvasId: input.canvasId,
    nodeId: input.nodeId,
    flowRunId: input.flowRunId,
    before: input.before,
    nodes: input.nodes,
    edges: input.edges,
    viewport: input.viewport,
  });

  if (!result.ok) {
    const job = result.job && serializeCanvasJob(result.job);
    const reason = canvasIssueKey({ lastError: result.error });
    return {
      ok: false,
      code: result.code,
      error: job?.error ?? (reason === 'EXECUTION_FAILED' ? canvasIssueKey({ lastError: result.code }) : reason),
      ...(result.creditUsd !== undefined ? { creditUsd: result.creditUsd } : {}),
      ...(result.requiredUsd !== undefined ? { requiredUsd: result.requiredUsd } : {}),
      ...(result.availableUsd !== undefined ? { availableUsd: result.availableUsd } : {}),
      ...(result.missingRequiredFields
        ? { missingRequiredFields: result.missingRequiredFields }
        : {}),
      ...(result.missingUpstreamNodeIds
        ? { missingUpstreamNodeIds: result.missingUpstreamNodeIds }
        : {}),
      ...(job ? { job } : {}),
    };
  }

  if ("waitingForUpstream" in result) {
    return {
      ok: true,
      waitingForUpstream: true,
      activeFlowRun: serializeCanvasFlowRun(result.activeFlowRun, user.clerkUserId),
      creditUsd: result.creditUsd,
    };
  }

  return {
    ok: true,
    job: serializeCanvasJob(result.job),
    creditUsd: result.creditUsd,
  };
}

// Polls active async jobs for a canvas project and returns updated job DTOs plus fresh creditUsd.
export async function pollCanvasJobsAction(input: {
  canvasId: string;
  jobIds: string[];
}): Promise<PollCanvasJobsActionResult> {
  const user = await requireAppUser();
  const result = await pollCanvasJobsForClient({
    clerkUserId: user.clerkUserId,
    canvasId: input.canvasId,
    jobIds: input.jobIds,
  });
  return {
    jobs: result.jobs.map(serializeCanvasJob),
    creditUsd: result.creditUsd,
  };
}

// Force-refreshes live Mentalok pricing/status metadata and returns the model catalog.
export async function refreshCanvasModelsAction(): Promise<{
  models: CanvasModelSpec[];
}> {
  await requireAppUser();
  const models = await getCanvasModelCatalog({ forceRefresh: true });
  return { models };
}

export async function runCanvasFlowAction(input: {
  canvasId: string;
  before?: import('@/model/canvas-agent').CanvasAgentGraph;
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  viewport?: CanvasViewport;
  nodeIds?: string[];
  rerunNodeIds?: string[];
  rerunAll?: boolean;
  affectedOnly?: boolean;
}): Promise<
  | { ok: true; activeFlowRun: CanvasFlowRunDto; creditUsd: number }
  | { ok: false; error: string; budgetIssue?: import('@/model/canvas-budget').CanvasBudgetIssue }
> {
  const user = await requireAppUser();
  const started = await runCanvasFlowWithPreSave({
    clerkUserId: user.clerkUserId,
    canvasId: input.canvasId,
    before: input.before,
    nodes: input.nodes,
    edges: input.edges,
    viewport: input.viewport,
    nodeIds: input.nodeIds,
    rerunNodeIds: input.rerunNodeIds,
    rerunAll: input.rerunAll,
    affectedOnly: input.affectedOnly,
  });
  if (!started.ok) return { ok: false, error: canvasIssueKey({ lastError: started.error }), budgetIssue: started.budgetIssue };

  return {
    ok: true,
    activeFlowRun: serializeCanvasFlowRun(started.activeFlowRun, user.clerkUserId),
    creditUsd: started.creditUsd,
  };
}

export async function stopCanvasFlowAction(canvasId: string, flowRunId?: string): Promise<{ ok: true }> {
  const user = await requireAppUser();
  if (flowRunId !== undefined && (typeof flowRunId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(flowRunId))) throw Error('Invalid flow ID');
  await stopCanvasFlowRun({ clerkUserId: user.clerkUserId, canvasId, flowRunId });
  return { ok: true };
}

export async function pollCanvasFlowAction(canvasId: string): Promise<{
  nodes: CanvasNode[];
  activeFlowRun?: CanvasFlowRunDto;
  activeFlowRuns: CanvasFlowRunDto[];
  creditUsd: number;
}> {
  const user = await requireAppUser();
  const polled = await pollCanvasFlowForClient({
    clerkUserId: user.clerkUserId,
    canvasId,
  });
  return {
    nodes: serializeCanvasNodes(polled.nodes),
    activeFlowRuns: (polled.activeFlowRuns ?? []).map(run => serializeCanvasFlowRun(run, user.clerkUserId)),
    ...(polled.activeFlowRun
      ? { activeFlowRun: serializeCanvasFlowRun(polled.activeFlowRun, user.clerkUserId) }
      : {}),
    creditUsd: polled.creditUsd,
  };
}

// Empty character node: store the finished Seedream blueprint as a library character.
export async function saveCanvasCharacterBlueprintAction(input: {
  name?: string;
  blueprintUrl?: string;
  prompt?: string;
  referenceImageUrls?: string[];
}): Promise<{ ok: true; character: PublicCharacter } | { ok: false; error: string }> {
  const result = await saveCanvasCharacterBlueprint(input);
  if (!result.ok) return result;
  const character = toPublicCharacter(result.character);
  revalidatePath("/app/characters");
  revalidatePath(`/app/characters/${character.id}`);
  return { ok: true, character };
}

// Canvas needs the version status and previews, not the character's internal diagnostics.
export async function refreshCanvasOutfitAction(characterId: string) {
  const { refreshCharacterAction } = await import('@/service/character/actions');
  const result = await refreshCharacterAction(characterId);
  if (!result.ok) return [];
  return result.character.versions.map(({ id, status, profileUrl, portraitUrl, blueprintUrl, error }) => ({
    id, status, profileUrl, portraitUrl, blueprintUrl,
    ...(status === 'failed' ? { error: canvasIssueKey({ lastError: error }) } : {}),
  }));
}

export async function generateCanvasCharacterOutfitAction(input: {
  characterId: string;
  outfitImages?: import("@/model/character").CharacterOutfitImage[];
  instruction: string;
  updateDefaultOutfit?: boolean;
}) {
  await requireAppUser();
  const result = await generateCanvasCharacterOutfit(input);
  return result.ok ? result : { ok: false as const, error: canvasIssueKey({ lastError: result.error }) };
}
