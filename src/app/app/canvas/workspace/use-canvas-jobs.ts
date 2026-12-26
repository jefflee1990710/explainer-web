"use client";

// Single-node runs and fallback polling. Flow runs own their own polling loop.
import { describeCanvasIssue } from '@/service/canvas/core/execution-issue';
import { formatCanvasJobError } from '../format-canvas-job-error';
import { dueCanvasJobs } from './canvas-job-refresh';

import { useCallback, useEffect, useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Edge } from "@xyflow/react";
import { toast } from "sonner";
import type { CanvasViewport } from "@/model/canvas";
import { pollCanvasJobsAction, runCanvasNodeAction } from "@/presentation/actions/canvas";
import type { CanvasJobDto } from "@/model/canvas-dto";
import { formatUsd } from "@/service/billing/usd";
import { track } from "@/presentation/components/analytics/track";
import { directorPlanningLocks } from "@/service/canvas/directors/director-plan-lock";
import { JOB_POLL_INTERVAL_MS } from "@/app/app/canvas/workspace/canvas-timing";
import {
  toDomainEdges,
  toDomainNodes,
  withRememberedJobOutputs,
  type FlowNode,
  type RememberedJobOutput,
} from "@/app/app/canvas/workspace/canvas-graph-state";
import type { SaveStatus } from "@/app/app/canvas/canvas-topbar";

type FlowWave = { current: number; total: number } | null;

export type CanvasJobsHookDeps = {
  getBeforeGraph: () => import("@/model/canvas-agent").CanvasAgentGraph;
  nodes: FlowNode[];
  flowNodeIds: ReadonlySet<string>;
  registerRun: (run: import('@/model/canvas-dto').CanvasFlowRunDto) => void;
  isZh: boolean;
  setNodes: Dispatch<SetStateAction<FlowNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  setSaveStatus: Dispatch<SetStateAction<SaveStatus>>;
  setIsFlowRunning: (value: boolean) => void;
  setFlowSettled: (value: "finished" | "stopped" | null) => void;
  setRunFailureIds: (ids: string[]) => void;
  setFlowWaveProgress: (wave: FlowWave) => void;
  syncWallet: (nextCreditUsd?: number) => void;
  scheduleAutosave: () => void;
  nodesRef: MutableRefObject<FlowNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
  jobOutputRef: MutableRefObject<Map<string, RememberedJobOutput>>;
  viewportRef: MutableRefObject<CanvasViewport>;
  activeProjectIdRef: MutableRefObject<string>;
  saveTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  planLockRef: MutableRefObject<ReturnType<typeof directorPlanningLocks>>;
};

export function useCanvasJobs(deps: CanvasJobsHookDeps) {
  const {
    getBeforeGraph,
    nodes,
    flowNodeIds,
    registerRun,
    isZh,
    setNodes,
    setEdges,
    setSaveStatus,
    setIsFlowRunning,
    setFlowSettled,
    setRunFailureIds,
    setFlowWaveProgress,
    syncWallet,
    scheduleAutosave,
    nodesRef,
    edgesRef,
    jobOutputRef,
    viewportRef,
    activeProjectIdRef,
    saveTimerRef,
    planLockRef,
  } = deps;

  // Applies polled or completed job updates back into React Flow node state.
  const applyJobUpdates = useCallback(
    (jobs: readonly CanvasJobDto[]) => {
      if (jobs.length === 0) return;
      const byNodeId = new Map<string, CanvasJobDto>();
      for (const job of jobs) {
        byNodeId.set(job.nodeId, job);
      }

      for (const job of jobs) {
        const previous = jobOutputRef.current.get(job.nodeId);
        const outputUrl = job.outputUrl ?? previous?.outputUrl;
        const outputKind = job.outputKind ?? previous?.outputKind;
        jobOutputRef.current.set(job.nodeId, {
          status: job.status,
          lastJobId: job.id,
          lastCostUsd: job.chargedUsd,
          ...(job.refundedUsd !== undefined ? { lastRefundJobId: job.id, lastRefundedUsd: job.refundedUsd } : {}),
          ...(job.klingDraft ? {klingDraft:job.klingDraft} : {}),
          ...(job.motionArtwork ? { motionArtwork: job.motionArtwork } : {}),
          ...(outputUrl ? { outputUrl } : {}),
          ...(outputKind ? { outputKind } : {}),
          ...(job.status === "failed" && job.error ? { lastError: job.error } : {}),
        });
      }

      setNodes((prev) =>
        withRememberedJobOutputs(prev, jobOutputRef.current),
      );

      // Update animated edge state for running targets.
      setEdges((prev) =>
        prev.map((e) => {
          const job = byNodeId.get(e.target);
          if (!job) return e;
          return {
            ...e,
            animated: job.status === "queued" || job.status === "running",
          };
        }),
      );
    },
    [jobOutputRef, setNodes, setEdges],
  );

  const pendingRuns = useRef(new Set<string>());
  const polling = useRef(false);
  // Progress updates must not restart the independent job timer.
  const reserved = useRef(flowNodeIds);
  useEffect(() => { reserved.current = flowNodeIds; }, [flowNodeIds]);
  const hasActiveJobs = useMemo(() => nodes.some(node => node.type === 'model' &&
    node.data.lastJobId && (node.data.status === 'queued' || node.data.status === 'running')), [nodes]);

  // One timer survives changes to the active job set. Read live nodes on every tick.
  useEffect(() => {
    if (!hasActiveJobs) return;
    const canvasId = activeProjectIdRef.current;
    const last = new Map<string, number>();
    let alive = true;
    const poll = async () => {
      if (polling.current || activeProjectIdRef.current !== canvasId) return;
      const now = Date.now();
      const candidates = nodesRef.current.filter(node => !reserved.current.has(node.id) && !pendingRuns.current.has(`${canvasId}:${node.id}`));
      const jobIds = dueCanvasJobs(candidates, viewportRef.current, window.innerWidth, window.innerHeight,
        document.visibilityState !== 'visible', last, now);
      if (!jobIds.length) return;
      polling.current = true;
      for (const id of jobIds) last.set(id, now);
      try {
        const res = await pollCanvasJobsAction({ canvasId, jobIds });
        if (!alive || activeProjectIdRef.current !== canvasId) return;
        // A shared refresh can settle or replace a job while a poll is in flight.
        const current = new Map(nodesRef.current.map(node => [node.id, node.data]));
        const updates = res.jobs.filter(job => {
          const data = current.get(job.nodeId);
          return data?.lastJobId === job.id && !pendingRuns.current.has(`${canvasId}:${job.nodeId}`) &&
            (data.status === 'queued' || data.status === 'running') &&
            !(data.status === 'running' && job.status === 'queued') && data.status !== job.status;
        });
        applyJobUpdates(updates);
        // Use the server receipt only, never graph fields supplied by collaborators.
        for (const { issue } of updates) {
          if (issue?.billing === 'refunded') toast.info(describeCanvasIssue(issue, isZh), { id: issue.trace });
        }
        syncWallet(res.creditUsd);
      } catch {
        // Keep polling silently on transient network hiccups.
      } finally {
        polling.current = false;
      }
    };
    const visible = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', visible);
    const timer = window.setInterval(poll, JOB_POLL_INTERVAL_MS);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(timer);
    };
  }, [hasActiveJobs, activeProjectIdRef, applyJobUpdates, syncWallet, nodesRef, viewportRef, isZh]);

  const onRunNode = useCallback(
    async (nodeId: string, finalizeDraft?: {jobId: string; confirmedUsd: number}, outdatedInputs?: import('@/service/canvas/core/upstream').OutdatedInputs) => {
      const canvasId = activeProjectIdRef.current;
      track("run_clicked", { canvas_id: canvasId, node_id: nodeId, finalize_draft: Boolean(finalizeDraft) });
      const runKey = `${canvasId}:${nodeId}`;
      const current = nodesRef.current.find(node => node.id === nodeId)?.data;
      if (current?.status === 'failed' && current.lastError === 'SUBMISSION_UNKNOWN') {
        toast.error(formatCanvasJobError(current.modelId, current.lastError, isZh, current.lastJobId, current.lastCostUsd));
        return;
      }
      if (planLockRef.current.nodeIds.has(nodeId) || pendingRuns.current.has(runKey)) return;
      pendingRuns.current.add(runKey);
      // Cancel pending autosave because runCanvasNodeAction saves the latest graph itself.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, status: "queued", lastError: undefined } }
            : n,
        ),
      );
      try {
        const res = await runCanvasNodeAction({
          finalizeDraft,
          outdatedInputs,
          // Intent is relative to the last acknowledged server graph, not a stale full replacement.
          before: getBeforeGraph(),
          canvasId,
          nodeId,
          nodes: toDomainNodes(
            withRememberedJobOutputs(nodesRef.current, jobOutputRef.current),
          ),
          edges: toDomainEdges(edgesRef.current),
          viewport: viewportRef.current,
        });
        if (activeProjectIdRef.current !== canvasId) return;
        syncWallet(res.creditUsd);
        if (!res.ok) {
          // Never reuse the prior job's trace or charge for a rejected submission.
          jobOutputRef.current.delete(nodeId);
          if (res.job) applyJobUpdates([res.job]);
          else setNodes((prev) =>
            prev.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      status: "failed",
                      lastError: res.error,
                      lastJobId: undefined,
                      lastCostUsd: undefined,
                    },
                  }
                : n,
            ),
          );
          if (res.error !== 'SUBMISSION_UNKNOWN') scheduleAutosave();
          if (res.missingRequiredFields?.length || res.missingUpstreamNodeIds?.length) {
            track('run_blocked_missing_input');
          }
          if (res.code === 'INSUFFICIENT_CREDIT') {
            track('run_blocked_insufficient_credits');
            const available = res.availableUsd ?? res.creditUsd;
            const balance = available == null ? '—' : formatUsd(available);
            const cost = res.requiredUsd == null ? '—' : formatUsd(res.requiredUsd);
            // Reuse the active card controls; don't change settings or retry a paid run automatically.
            const card = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`);
            const model = card?.querySelector<HTMLElement>('button[title="Change model"], button[title="更換模型"], select[aria-label="Text model"], select[aria-label="文字模型"]');
            const duration = card?.querySelector<HTMLInputElement>('input[aria-label="Video duration"], input[aria-label="影片秒數"]');
            const { showCreditOptions } = await import('./canvas-credit-options');
            showCreditOptions({ isZh, cost, balance, model, duration });
          } else {
            toast.error(formatCanvasJobError(res.job?.modelId, res.error, isZh, res.job?.id, res.job?.chargedUsd));
          }
          return;
        }
        if ("waitingForUpstream" in res) {
          // Forget the previous job so autosave cannot restore an old preview's completed status.
          const existingJob = jobOutputRef.current.get(nodeId);
          const hasActiveJob = existingJob?.status === "running" || existingJob?.status === "queued";
          if (!hasActiveJob) {
            jobOutputRef.current.delete(nodeId);
            setNodes((prev) => prev.map((node) => node.id === nodeId
              ? { ...node, data: { ...node.data, status: "queued", lastJobId: undefined } }
              : node));
          }
          registerRun(res.activeFlowRun);
          setIsFlowRunning(true);
          setFlowSettled(null);
          setRunFailureIds([...(res.activeFlowRun.failedNodeIds ?? [])]);
          setFlowWaveProgress({ current: res.activeFlowRun.currentWave, total: res.activeFlowRun.totalWaves });
          setSaveStatus("saved");
          toast.info(isZh ? "等待上游，所有輸入就緒後會自動執行這個節點" : "Waiting for the upstream node; this node runs when it finishes");
          return;
        }
        applyJobUpdates([res.job]);
        setSaveStatus("saved");
        if (res.job.status === "completed") {
          toast.success(isZh ? "節點完成" : "Node completed");
        }
      } catch {
        if (activeProjectIdRef.current !== canvasId) return;
        // A lost response may still have created a paid job. Do not autosave a failure over it.
        jobOutputRef.current.delete(nodeId);
        setNodes((prev) => prev.map((n) => n.id === nodeId
          ? { ...n, data: { ...n.data, status: 'failed', lastError: 'SUBMISSION_UNKNOWN', lastJobId: undefined, lastCostUsd: undefined } }
          : n));
        toast.error(formatCanvasJobError(undefined, 'SUBMISSION_UNKNOWN', isZh));
      } finally {
        pendingRuns.current.delete(runKey);
      }
    },
    [activeProjectIdRef, applyJobUpdates, edgesRef, isZh, jobOutputRef, nodesRef,
      getBeforeGraph, planLockRef, saveTimerRef, scheduleAutosave, setFlowSettled, setFlowWaveProgress,
      registerRun, setIsFlowRunning, setNodes, setRunFailureIds, setSaveStatus, syncWallet, viewportRef],
  );

  return { onRunNode };
}
