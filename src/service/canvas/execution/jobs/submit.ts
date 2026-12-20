// Validates one model card, charges USD Credit, and either queues a worker or dispatches now.
// Callers keep importing submitCanvasNodeJob from "@/service/canvas/execution/executor".

import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { nodeResources, resourceOwner } from '@/service/canvas/sharing/resources';
import { ObjectId } from "mongodb";
import { lockedOutputMessage } from '@/service/canvas/review';
import { findFlow, flowWriteIds, runningFlows } from '@/service/canvas/core/active-flows';
import { CanvasBudgetError } from './budget';
import { UpstreamChangedError } from './submission';
import { executionSettings } from '@/service/canvas-agent/execution-approval';
import { canvasTextUserRates } from '@/service/canvas/catalog/text-token-price';
import type { CanvasJob, CanvasNode, CanvasProject } from "@/model/canvas";
import { guidedWriterPrompt } from '@/service/canvas/model-prompt-skill';
import { applyCompletedJobOutputs, modelPromptVars, resolveNodeInputs } from "@/service/canvas/core/graph";
import { fillToolParams } from "@/service/canvas/core/settings/fill";
import { renderPromptTemplate } from "@/service/canvas/core/settings/template";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { generationIdentity } from '@/service/canvas/history/generation';
import { VIDEO_STYLE_TRANSFER_MODEL_ID } from "@/service/canvas/catalog/video-style-transfer";
import { clipStillQuote } from "@/service/clip-stage";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { planVideoStyleTransfer } from "@/service/canvas/execution/video-style-transfer";
import { isOpenRouterHeyGenAvatarModel } from "@/service/openrouter/generate";
import { probeRemoteDurationSec } from "@/service/canvas/execution/caption-transcribe";
import {
  isInsufficientCreditError,
  resolveDeps,
  toErrorMessage,
  type CanvasExecutorDeps,
  type SubmitCanvasNodeJobInput,
  type SubmitCanvasNodeJobResult,
} from "@/service/canvas/execution/jobs/deps";
import { executeDispatchedCanvasJob } from "@/service/canvas/execution/jobs/dispatch";
import { isAllowedCanvasMediaUrl } from '../media-url-guard';
import { SKETCH_TO_IMAGE_MODEL_ID, prepareSketchToImageRun } from '@/service/canvas/core/sketch-to-image';
import { STYLE_TRANSFER_MODEL_ID, prepareStyleTransferRun } from "@/service/canvas/core/style-transfer";
import { canvasProviderAdapter } from "@/service/canvas/execution/providers";
import { SEQUENCE_MODEL_ID } from "@/model/canvas-sequence";
import { readSequence, syncSequenceWithEdges } from "@/service/canvas/core/sequence";
import { fusedOutputRef } from "@/service/canvas/core/chain-fusion";
import { busyUpstreamModelIds, isBusyStatus, pendingWrites } from "../flow/upstream";
import { upstreamRunState } from '@/service/canvas/core/upstream';
import { isDeepStrictEqual } from 'node:util';

// Restores outputUrl from the newest completed job when a stale graph save wiped it.
async function hydrateMissingModelOutputs(
  project: CanvasProject,
  deps: CanvasExecutorDeps,
  actorUserId: string,
): Promise<CanvasNode[]> {
  const missingNodeIds = project.nodes
    .filter((item) => item.type === "model" && !item.data.outputUrl?.trim())
    .map((item) => item.id);
  if (missingNodeIds.length === 0) return project.nodes;

  const completedJobs = await deps.findCompletedJobOutputs(
    project._id,
    actorUserId,
    missingNodeIds,
  );
  // A pending or stale node can only recover the exact replacement job, never an older preview.
  const jobs = completedJobs.filter((job) => {
    const data = project.nodes.find((node) => node.id === job.nodeId)?.data;
    if (!data || data.status === "failed" || data.staleOutputUrl === job.outputUrl) return false;
    if (data.lastJobId) return data.lastJobId === job._id.toHexString();
    return !data.staleOutputUrl && !isBusyStatus(data.status);
  });
  const hydrated = applyCompletedJobOutputs(project.nodes, jobs);
  const now = deps.now();
  for (const item of hydrated) {
    if (item.type !== "model" || !item.data.outputUrl) continue;
    const previous = project.nodes.find((node) => node.id === item.id);
    if (!previous || previous.data.outputUrl?.trim()) continue;
    await deps.updateCanvasNodeState({
      canvasId: project._id,
      clerkUserId: jobs.find((job) => job.nodeId === item.id && job.outputUrl === item.data.outputUrl)?.clerkUserId ?? actorUserId,
      expectedJobId: jobs.find((job) => job.nodeId === item.id && job.outputUrl === item.data.outputUrl)?._id.toHexString(),
      nodeId: item.id,
      patch: {
        outputUrl: item.data.outputUrl,
        ...(item.data.outputKind ? { outputKind: item.data.outputKind } : {}),
        status: "completed",
        lastError: undefined,
      },
      updatedAt: now,
    });
  }
  return hydrated;
}

// Validates a model node, pre-charges authoritative USD credit, creates a `canvas_jobs`
// record, dispatches to its provider adapter, and auto-refunds on any submit error.
export async function submitCanvasNodeJob(
  input: SubmitCanvasNodeJobInput,
  deps?: Partial<CanvasExecutorDeps>,
  preview?: { prepared: (costUsd: number) => never },
): Promise<SubmitCanvasNodeJobResult> {
  const resolved = resolveDeps(deps);

  if (!ObjectId.isValid(input.canvasId)) {
    return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
  }
  const canvasObjectId = new ObjectId(input.canvasId);
  const loadedProject = await resolved.findCanvasProject(
    canvasObjectId,
    input.clerkUserId,
  );
  if (!loadedProject) {
    return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
  }
  const project = loadedProject;
  if (project.outputLocks?.some(lock=>lock.nodeId===input.nodeId)) {
    return {ok:false,code:'INVALID_INPUTS',error:lockedOutputMessage};
  }
  const run = input.flowRunId ? findFlow(project, input.flowRunId) : undefined;
  if (input.flowRunId && (!run || run.status !== 'running' || run.aborted ||
      (run.runnerUserId ?? project.clerkUserId) !== input.clerkUserId || !flowWriteIds(run).includes(input.nodeId))) {
    return { ok: false, code: 'INVALID_INPUTS', error: '工作流付款者、節點或狀態不符，請重新執行' };
  }
  const otherRuns = runningFlows(project).filter(other => other.flowRunId !== input.flowRunId);
  if (otherRuns.some(other => flowWriteIds(other).includes(input.nodeId) &&
    (input.flowRunId || other.assistantApproval || !other.failedNodeIds.includes(input.nodeId)))) {
    return { ok: false, code: 'INVALID_INPUTS', error: '節點已在工作流中排程，請等待執行完成' };
  }

  const node = project.nodes.find((item) => item.id === input.nodeId);
  if (!node || node.type !== "model") {
    return {
      ok: false,
      code: "INVALID_NODE",
      error: "找不到可執行的模型節點",
    };
  }

  const catalog = await resolved.getCatalog();
  const spec = node.data.modelId
    ? findCanvasModel(node.data.modelId, catalog)
    : undefined;
  if (!spec) {
    return {
      ok: false,
      code: "INVALID_MODEL",
      error: `不支援的模型：${node.data.modelId || "(未選擇)"}`,
    };
  }

  if (isExplainerPlannerNode(node) || isScroDirectorNode(node)) {
    return {
      ok: false,
      code: "INVALID_INPUTS",
      error: isScroDirectorNode(node)
        ? "先按建立展開換角或換場，再執行展開後的節點"
        : "解說分鏡規劃完成後會展開成節點，請執行展開後的節點",
    };
  }

  if (input.finalizeDraft !== undefined) {
    const { prepareKlingFinalization } = await import('./kling-finalize');
    const job = await prepareKlingFinalization(input, node, spec, resolved);
    if (!job) return { ok: false, code: 'INVALID_INPUTS', error: '無法確認草稿或定稿費用，請重新整理並確認原草稿。' };
    const error = canvasProviderAdapter(spec.provider)?.credentialError?.(spec, resolved);
    if (error) return { ok:false, code:'PROVIDER_UNAVAILABLE', error };
    if (preview) preview.prepared(job.chargedUsd);
    return persistAndDispatch(job, input, resolved, () => executeDispatchedCanvasJob({
      initialJob: job, node, spec, inputs: {refImages:[], videos:[]}, presetId: job.presetId ?? spec.defaultPresetId,
    }, resolved));
  }

  const restrictions = nodeRestrictionIssues(node, project.edges, spec, catalog);
  if (restrictions.length) return { ok: false, code: 'INVALID_INPUTS', error: restrictions.join(' | ') };

  // Verify provider credentials before charging any USD credit.
  const adapter = canvasProviderAdapter(spec.provider);
  const credentialError = adapter?.credentialError?.(spec, resolved);
  if (credentialError) {
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    return {
      ok: false,
      code: "PROVIDER_UNAVAILABLE",
      error: credentialError,
      creditUsd,
    };
  }

  const hydratedNodes = preview ? project.nodes : await hydrateMissingModelOutputs(project, resolved, input.clerkUserId);
  const fusedUpstream = new Set(input.fusedUpstream ?? []);
  const projectNodes =
    fusedUpstream.size === 0
      ? hydratedNodes
      : hydratedNodes.map((n) =>
          fusedUpstream.has(n.id)
            ? { ...n, data: { ...n.data, status: "completed" as const, outputUrl: fusedOutputRef(n.id) } }
            : n,
        );
  const inputCheck = resolveNodeInputs(
    node.id,
    projectNodes,
    project.edges,
    catalog,
  );
  // Recheck the graph used for the paid snapshot, including optional wired inputs.
  // Flow consent is read from the payer's reservation, never from a submit payload.
  const approved = run?.assistantApproval ? undefined : run?.outdatedApprovals?.find(entry => entry.nodeId === node.id)?.inputs;
  const consent = preview ? undefined : run ? approved : input.outdatedInputs;
  const reserved = consent && new Set(runningFlows(project).flatMap(flow => [...pendingWrites(flow)]));
  const outdatedInputs = consent && isDeepStrictEqual(consent, upstreamRunState(projectNodes, project.edges, node.id, reserved))
    ? consent : undefined;
  if (!run && consent && !outdatedInputs) {
    return { ok: false, code: 'INVALID_INPUTS', error: '上游輸出已變更，請重新確認後執行' };
  }
  const waitingOn = busyUpstreamModelIds(projectNodes, project.edges, node.id, otherRuns, outdatedInputs);
  if (waitingOn.length) {
    return {
      ok: false,
      code: "INVALID_INPUTS",
      error: "等待上游節點產生最新輸出",
      upstreamPending: true,
      missingUpstreamNodeIds: inputCheck.ok ? waitingOn : [...new Set([...waitingOn, ...inputCheck.missingUpstreamNodeIds])],
      ...(!inputCheck.ok ? { missingRequiredFields: inputCheck.missingRequiredFields } : {}),
    };
  }
  if (!inputCheck.ok) {
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    const details: string[] = inputCheck.reason ? [inputCheck.reason] : [];
    if (inputCheck.missingRequiredFields.length > 0) {
      details.push(`缺少必要輸入：${inputCheck.missingRequiredFields.join(", ")}`);
    }
    if (inputCheck.missingUpstreamNodeIds.length > 0) {
      details.push("上游節點尚未產生輸出");
    }
    return {
      ok: false,
      code: "INVALID_INPUTS",
      error: details.join("；") || inputCheck.reason || "節點輸入不完整",
      missingRequiredFields: inputCheck.missingRequiredFields,
      missingUpstreamNodeIds: inputCheck.missingUpstreamNodeIds,
      creditUsd,
    };
  }

  // Keep the Scro tool on the canvas and dispatch the chosen image model's job.
  let activeSpec = spec;
  let activeInputs = inputCheck.inputs;
  if (spec.category === 'text' && activeInputs.prompt) {
    activeInputs = { ...activeInputs, prompt: guidedWriterPrompt(activeInputs.prompt, node.id, projectNodes, project.edges) };
  }
  let activeAdapter = adapter;
  if (spec.id === STYLE_TRANSFER_MODEL_ID || spec.id === SKETCH_TO_IMAGE_MODEL_ID) {
    if (spec.id === SKETCH_TO_IMAGE_MODEL_ID && activeInputs.refImages.some(url => !isAllowedCanvasMediaUrl(url))) {
      return { ok: false, code: 'INVALID_INPUTS', error: '參考圖片來源不受支援，請重新上傳或產生圖片。' };
    }
    const prepare = spec.id === SKETCH_TO_IMAGE_MODEL_ID ? prepareSketchToImageRun : prepareStyleTransferRun;
    const prepared = prepare(node, inputCheck.inputs, catalog);
    if (!prepared.ok) {
      const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
      return {
        ok: false,
        code: "INVALID_INPUTS",
        error: prepared.reason,
        missingRequiredFields: prepared.missingRequiredFields,
        creditUsd,
      };
    }
    activeSpec = prepared.spec;
    activeInputs = prepared.inputs;
    activeAdapter = canvasProviderAdapter(activeSpec.provider);
    const imageCredentialError = activeAdapter?.credentialError?.(activeSpec, resolved);
    if (imageCredentialError) {
      const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
      return {
        ok: false,
        code: "PROVIDER_UNAVAILABLE",
        error: imageCredentialError,
        creditUsd,
      };
    }
  }

  const providerCheck = activeAdapter?.validateInputs?.(activeSpec, node, activeInputs);
  if (providerCheck && !providerCheck.ok) {
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    return {
      ok: false,
      code: "INVALID_INPUTS",
      error: providerCheck.reason,
      missingRequiredFields: providerCheck.missingRequiredFields,
      creditUsd,
    };
  }

  const settingVars = modelPromptVars(node.id, projectNodes, project.edges, catalog);
  const filledParams = fillToolParams(spec.id, node.data.toolParams, settingVars, catalog);
  let frameCostUsd: number | undefined;
  if (spec.provider === "scro") {
    if (spec.id === 'scro:explainer-frame' || spec.id === 'scro:director-frame') {
      const id = filledParams?.plannerVideoId;
      const clip = filledParams?.clipNumber;
      const video = typeof id === 'string' && ObjectId.isValid(id)
        ? await resolved.findCanvasFrameProject(new ObjectId(id), project._id) : null;
      if (typeof clip !== 'number' || !video?.phaseA?.clips.some(row => row.clipNumber === clip)) {
        return {ok:false,code:'INVALID_INPUTS',error:'分鏡未綁定此畫布，請重新建立分鏡'};
      }
      // Legacy cards render the backing storyboard, independent of the card's model label.
      frameCostUsd = clipStillQuote(video, clip).chargedUsd;
    }
    for (const ref of nodeResources({ ...node, data: { ...node.data, toolParams: filledParams } })) {
      const owner = resourceOwner(project.resourceGrants ?? [], ref.kind, ref.id);
      if (!owner || !await resolved.ownsCanvasResource(ref.kind, ref.id, owner)) {
        return { ok: false, code: "INVALID_INPUTS", error: "私人資源尚未獲擁有者授權，請由資源擁有者清除選擇並保存，再重新選擇及保存" };
      }
    }
  }

  // Recalculate authoritative USD cost server-side before deducting wallet balance.
  const durationPresetSec =
    node.data.toolParams?.durationPreset === "15s"
      ? 15
      : node.data.toolParams?.durationPreset === "30s"
        ? 30
        : node.data.toolParams?.durationPreset === "45s"
          ? 45
          : node.data.toolParams?.durationPreset === "60s"
            ? 60
            : undefined;

  let resolvedDurationSeconds =
    spec.id === "scro:explainer"
      ? durationPresetSec ?? node.data.durationSeconds
      : node.data.durationSeconds ?? durationPresetSec;

  // Freeze the exact duration sent to Kling, including the default on older cards.
  if (spec.provider === 'higgsfield') resolvedDurationSeconds = node.data.durationSeconds ?? spec.defaultDurationSeconds ?? 5;

  // Every HeyGen avatar (Avatar IV, Avatar 6, Avatar 6 Turbo) runs as long as its wired audio.
  const isHeyGen = spec.provider === "openrouter" && isOpenRouterHeyGenAvatarModel(spec.providerModelId);
  if (spec.id === "scro:talking-head" || isHeyGen) {
    if (inputCheck.inputs.refAudio) {
      const probed = await resolved.probeAudioDurationSec?.(inputCheck.inputs.refAudio).catch(() => null);
      if (!probed || !Number.isFinite(probed) || probed <= 0 || probed > 120) {
        return { ok: false, code: "INVALID_INPUTS", error: "請上傳可讀取且不超過 120 秒的音訊" };
      }
      resolvedDurationSeconds = Math.max(5, Math.ceil(probed));
    } else if (
      !isHeyGen &&
      resolvedDurationSeconds === undefined &&
      inputCheck.inputs.prompt?.trim()
    ) {
      const text = inputCheck.inputs.prompt.trim();
      const cjkChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
      const latinWords = text.replace(/[\u4e00-\u9fff]/g, " ").trim().split(/\s+/).filter(Boolean).length;
      const estimated = Math.ceil(cjkChars / 4 + latinWords / 2.5);
      resolvedDurationSeconds = Math.min(120, Math.max(5, estimated));
    }
  }

  if (
    spec.provider === "google" &&
    spec.category === "video" &&
    inputCheck.inputs.startImage &&
    inputCheck.inputs.endImage
  ) {
    // Omni interpolates two frames for at most 10 seconds.
    resolvedDurationSeconds = Math.min(resolvedDurationSeconds ?? 10, 10);
  }

  if ((spec.id === "scro:auto-captions" || spec.id === "scro:clean-speech") && inputCheck.inputs.video) {
    const probed = await probeRemoteDurationSec(inputCheck.inputs.video).catch(() => null);
    // A failed probe still bills a short clip so the run is not free.
    resolvedDurationSeconds = probed && probed > 0 ? probed : resolvedDurationSeconds ?? 10;
  }

  // Image style transfer already swapped activeSpec. Video style transfer overrides only the charge.
  let chargeSpec = activeSpec;
  if (spec.id === VIDEO_STYLE_TRANSFER_MODEL_ID) {
    const planned = planVideoStyleTransfer({
      node,
      videoUrl: inputCheck.inputs.video,
      catalog,
    });
    if (!planned.ok) {
      const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
      return {
        ok: false,
        code: "INVALID_INPUTS",
        error: planned.reason,
        missingRequiredFields: planned.missing,
        creditUsd,
      };
    }
    const targetError = canvasProviderAdapter(planned.plan.model.provider)?.credentialError?.(
      planned.plan.model,
      resolved,
    );
    if (targetError) {
      const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
      return {
        ok: false,
        code: "PROVIDER_UNAVAILABLE",
        error: targetError,
        creditUsd,
      };
    }
    chargeSpec = planned.plan.model;
    resolvedDurationSeconds = planned.plan.durationSeconds;
  }

  if (chargeSpec.provider === "openrouter" && chargeSpec.providerModelId === "black-forest-labs/flux-video-edit") {
    const sourceSeconds = activeInputs.video
      ? await resolved.probeVideoDurationSec?.(activeInputs.video).catch(() => null)
      : null;
    if (typeof sourceSeconds !== "number" || !Number.isFinite(sourceSeconds) || sourceSeconds <= 0) {
      return { ok: false, code: "INVALID_INPUTS", error: "無法讀取來源影片長度，請重新上傳影片後重試" };
    }
    // FLUX preserves the full source clip; the slider is not a billing authority.
    resolvedDurationSeconds = Math.ceil(sourceSeconds);
  }

  const costUsd = frameCostUsd ?? estimateCanvasModelCostUsd(chargeSpec, {
    durationSeconds: resolvedDurationSeconds,
    resolution: node.data.resolution,
    referenceImages: activeInputs.refImages.length,
  });

  // An approved assistant flow cannot acquire new scope, settings or prices while queued.
  const approval = run?.assistantApproval;
  const currentTokenRates = activeSpec.category === 'text' ? canvasTextUserRates(activeSpec.id, resolved.now()) : undefined;
  const approvedTokenRates = approval?.tokenRates?.[node.id];
  // Consult immutable job records, not editable lastJobId/output fields alone.
  const provenanceIds = approval ? project.nodes.filter(n => Object.hasOwn(approval.costs, n.id) && n.data.lastJobId && ObjectId.isValid(n.data.lastJobId)).map(n => new ObjectId(n.data.lastJobId!)) : [];
  const provenance = provenanceIds.length ? (await resolved.findCanvasJobsByIds(canvasObjectId, input.clerkUserId, provenanceIds)).filter(j =>
    j.flowRunId === input.flowRunId && j.clerkUserId === input.clerkUserId && j.canvasId.equals(canvasObjectId) && Object.hasOwn(approval!.costs, j.nodeId)) : [];
  if (approval && (approval.settings !== executionSettings(project.nodes, project.edges, Object.keys(approval.costs), provenance) ||
      !Object.hasOwn(approval.costs,node.id) || (approval.costs[node.id] !== null && approval.costs[node.id] !== costUsd) ||
      (currentTokenRates && JSON.stringify(approvedTokenRates) !== JSON.stringify(currentTokenRates)))) {
    return {ok:false,code:'INVALID_INPUTS',error:'Assistant approval changed. Request a new price and confirm again.'};
  }
  // Preview stops before any job, claim, wallet mutation or provider dispatch.
  if (preview) preview.prepared(costUsd);

  const jobId = new ObjectId();
  // Prepare the full recoverable job before entering the atomic submission transaction.

  const now = resolved.now();
  const presetId =
    activeAdapter?.presetFromCatalog
      ? node.data.presetId && activeSpec.presets.includes(node.data.presetId)
        ? node.data.presetId
        : activeSpec.defaultPresetId
      : node.data.aspectRatio || node.data.presetId || activeSpec.defaultPresetId;

  const negativePrompt = node.data.negativePrompt?.trim()
    ? renderPromptTemplate(node.data.negativePrompt.trim(), settingVars).text.trim()
    : "";
  // Record a lookup key only. Explicit runs always continue through normal submission.
  const identity = generationIdentity(node, projectNodes, project.edges, catalog);
  const inputSnapshot: Record<string, unknown> = {
    ...(identity ? { generationFingerprint: identity.fingerprint } : {}),
    // Freeze provider settings: collaborators may edit the node while a paid job waits.
    executionNodeData: structuredClone(node.data),
    ...(activeInputs.prompt ? { prompt: activeInputs.prompt } : {}),
    ...(activeInputs.captionTimings ? { captionTimings: activeInputs.captionTimings } : {}),
    ...(negativePrompt ? { negativePrompt } : {}),
    ...(typeof node.data.seed === "number" ? { seed: node.data.seed } : {}),
    ...(node.data.aspectRatio ? { aspectRatio: node.data.aspectRatio } : {}),
    ...(node.data.resolution ? { resolution: node.data.resolution } : {}),
    ...(resolvedDurationSeconds !== undefined
      ? { durationSeconds: resolvedDurationSeconds }
      : {}),
    ...(spec.id === SEQUENCE_MODEL_ID
      ? {
          // Clips wired since the timeline was last opened still render, at the end.
          toolParams: fillToolParams(
            spec.id,
            {
              ...(filledParams ?? {}),
              sequence: syncSequenceWithEdges(readSequence(filledParams), node.id, project.edges),
            },
            settingVars,
            catalog,
          ),
        }
      : filledParams
        ? { toolParams: filledParams }
        : {}),
    ...(activeInputs.image ? { image: activeInputs.image } : {}),
    ...(activeInputs.startImage
      ? { startImage: activeInputs.startImage }
      : {}),
    ...(activeInputs.endImage
      ? { endImage: activeInputs.endImage }
      : {}),
    ...(activeInputs.refImages.length > 0
      ? { refImages: activeInputs.refImages }
      : {}),
    ...(activeInputs.outfitRefs && activeInputs.outfitRefs.length > 0
      ? { outfitRefs: activeInputs.outfitRefs }
      : {}),
    ...(activeInputs.characterRefPositions?.length
      ? { characterRefPositions: activeInputs.characterRefPositions }
      : {}),
    ...(activeInputs.video ? { video: activeInputs.video } : {}),
    ...(activeInputs.videos.length > 0
      ? { videos: activeInputs.videos }
      : {}),
    ...(activeInputs.refAudio
      ? { refAudio: activeInputs.refAudio }
      : {}),
    ...(activeInputs.overlayVideo
      ? { overlayVideo: activeInputs.overlayVideo }
      : {}),
    ...(activeInputs.audios?.length ? { audios: activeInputs.audios } : {}),
    ...(activeInputs.sequenceSources ? { sequenceSources: activeInputs.sequenceSources } : {}),
    presetId,
  };

  const initialJob: CanvasJob = {
    _id: jobId,
    clerkUserId: input.clerkUserId,
    canvasId: canvasObjectId,
    nodeId: node.id,
    ...(input.flowRunId ? { flowRunId: input.flowRunId } : {}),
    ...(input.fusedIntoJobId ? { fusedIntoJobId: input.fusedIntoJobId } : {}),
    provider: activeSpec.provider,
    modelId: activeSpec.id,
    providerModelId: activeSpec.providerModelId,
    presetId,
    status: "queued",
    inputSnapshot,
    chargedUsd: costUsd,
    ...(approvedTokenRates ? { approvedTokenRates: {...approvedTokenRates} } : {}),
    spendEventKey: `canvas:${jobId.toHexString()}`,
    outputKind: activeSpec.output.type,
    createdAt: now,
    updatedAt: now,
  };

  // Approved runs already compare the full graph. Fused inputs are produced inside the job.
  const edges = project.edges.filter(edge => edge.target === node.id);
  const sources = new Set(edges.map(edge => edge.source));
  const upstream = projectNodes.filter(source => sources.has(source.id) && !fusedUpstream.has(source.id));
  return persistAndDispatch(initialJob, input, resolved, () => executeDispatchedCanvasJob({
    initialJob, spec: activeSpec, inputs: activeInputs, presetId,
    node: resolvedDurationSeconds !== undefined
      ? { ...node, data: { ...node.data, durationSeconds: resolvedDurationSeconds } } : node,
  }, resolved), approval ? { nodes: project.nodes, edges: project.edges, approval } : undefined,
    !approval && upstream.length ? { nodes: upstream, edges, ...(outdatedInputs ? { outdatedInputs } : {}) } : undefined);
}

// Both generation and finalization share the atomic claim, budget check and debit.
async function persistAndDispatch(initialJob: CanvasJob, input: SubmitCanvasNodeJobInput,
  resolved: CanvasExecutorDeps, dispatch: () => Promise<SubmitCanvasNodeJobResult>,
  approvedGraph?: import('./flow-claim').ApprovedGraph,
  upstream?: import('./submission').UpstreamSnapshot): Promise<SubmitCanvasNodeJobResult> {
  const { _id: jobId, chargedUsd: costUsd } = initialJob;
  try {
    if (!await resolved.persistCanvasSubmission(initialJob, approvedGraph, upstream)) {
      return { ok: false, code: 'INVALID_INPUTS', error: '節點正在執行或畫布權限已變更，請重新整理' };
    }
  } catch (error) {
    if (error instanceof UpstreamChangedError) return { ok: false, code: 'INVALID_INPUTS', error: error.message, upstreamPending: true };
    if (error instanceof CanvasBudgetError) return { ok: false, code: 'INVALID_INPUTS', error: error.message };
    // Never compensate an ambiguous commit: a committed queued job is recovered by the worker.
    if (isInsufficientCreditError(error)) {
      const availableUsd = await resolved.getUserCreditUsd(input.clerkUserId);
      return { ok: false, code: 'INSUFFICIENT_CREDIT', error: toErrorMessage(error, 'USD Credit 餘額不足'), requiredUsd: costUsd, availableUsd, creditUsd: availableUsd };
    }
    return { ok: false, code: 'PROVIDER_ERROR', error: '無法確認任務提交結果，請重新整理查看任務狀態' };
  }

  if (input.queueToWorker || input.deferWorker || initialJob.modelId === 'ffmpeg:sequence') {
    if (!input.deferWorker) await resolved.enqueueCanvasNodeWorkerTask?.(jobId, initialJob.modelId);
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    return { ok: true, job: initialJob, creditUsd };
  }

  return dispatch();
}
