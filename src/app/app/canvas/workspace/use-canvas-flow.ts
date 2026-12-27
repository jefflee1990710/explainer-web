"use client";

// Run Flow: live header status, the 3s poll, start, stop, and a group's run.
// The workspace keeps importing nothing from the worker; this hook only calls Server Actions.

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Edge } from "@xyflow/react";
import { formatCanvasJobError } from '../format-canvas-job-error';
import { toast } from "sonner";
import type { CanvasGroup, CanvasViewport } from "@/model/canvas";
import { pollCanvasFlowAction, runCanvasFlowAction, stopCanvasFlowAction } from "@/presentation/actions/canvas";
import type { CanvasProjectDto } from "@/model/canvas-dto";
import { computeExecutionWaves } from "@/service/canvas/core/graph";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";
import { flowPatch } from './flow-patch';
import { useBudgetRecovery } from './use-budget-recovery';
import { executionWaits } from '@/service/canvas/core/execution-monitor';
import { outdatedNodeReasons } from "@/service/canvas/core/stale-outputs";
import { directorPlanningLocks } from "@/service/canvas/directors/director-plan-lock";
import { deriveCanvasFlowHeaderStatus } from "@/app/app/canvas/flow-header-status";
import type { SaveStatus } from "@/app/app/canvas/canvas-topbar";
import { JOB_POLL_INTERVAL_MS } from "@/app/app/canvas/workspace/canvas-timing";
import {
  toDomainEdges,
  toDomainNodes,
  withRememberedJobOutputs,
  type FlowNode,
  type RememberedJobOutput,
} from "@/app/app/canvas/workspace/canvas-graph-state";

export type CanvasFlowHookDeps = {
  getBeforeGraph: () => import("@/model/canvas-agent").CanvasAgentGraph;
  initialFlowRun: CanvasProjectDto["activeFlowRun"];
  initialFlowRuns?: CanvasProjectDto["activeFlowRuns"];
  domainNodes: CanvasProjectDto['nodes'];
  cardInputs: CanvasProjectDto['nodes'];
  domainEdges: CanvasProjectDto['edges'];
  nodes: FlowNode[];
  edges: Edge[];
  models: readonly CanvasModelSpec[];
  locale: string;
  isZh: boolean;
  setNodes: Dispatch<SetStateAction<FlowNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  setSaveStatus: Dispatch<SetStateAction<SaveStatus>>;
  syncWallet: (nextCreditUsd?: number) => void;
  nodesRef: MutableRefObject<FlowNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
  jobOutputRef: MutableRefObject<Map<string, RememberedJobOutput>>;
  viewportRef: MutableRefObject<CanvasViewport>;
  activeProjectIdRef: MutableRefObject<string>;
  saveTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  planLockRef: MutableRefObject<ReturnType<typeof directorPlanningLocks>>;
  groups: readonly CanvasGroup[];
};

export function useCanvasFlow(deps: CanvasFlowHookDeps) {
  const {
    initialFlowRun,
    nodes,
    edges,
    models,
    locale,
    isZh,
    setNodes,
    setEdges,
    setSaveStatus,
    syncWallet,
    nodesRef,
    edgesRef,
    jobOutputRef,
    viewportRef,
    activeProjectIdRef,
    saveTimerRef,
    planLockRef,
    groups,
  } = deps;

  const [isFlowRunning, setIsFlowRunning] = useState(
    initialFlowRun?.status === "running",
  );
  const [flowWaveProgress, setFlowWaveProgress] = useState<{
    current: number;
    total: number;
  } | null>(
    initialFlowRun
      ? {
          current: initialFlowRun.currentWave,
          total: initialFlowRun.totalWaves,
        }
      : null,
  );
  // finished = a Run Flow ended; stopped = the user stopped it. The header text is derived from cards.
  const [flowSettled, setFlowSettled] = useState<"finished" | "stopped" | null>(() => {
    const status = initialFlowRun?.status;
    if (status === "completed" || status === "failed") return "finished";
    if (status === "stopped") return "stopped";
    return null;
  });
  // Failures belonging to the flow that is running now. Idle header text ignores this and reads each card.
  const [runFailureIds, setRunFailureIds] = useState<string[]>(
    initialFlowRun?.status === "running"
      ? [...(initialFlowRun.failedNodeIds ?? [])]
      : [],
  );

  const [activeFlowRuns, setActiveFlowRuns] = useState(() => deps.initialFlowRuns ??
    (initialFlowRun?.status === 'running' ? [initialFlowRun] : []));
  const { cardInputs, domainEdges } = deps;
  const budget = useBudgetRecovery(initialFlowRun, deps.domainNodes, domainEdges, models);
  const { refreshBudget, terminal } = budget;
  const waits = useMemo(() => executionWaits(cardInputs, domainEdges, activeFlowRuns), [cardInputs, domainEdges, activeFlowRuns]);
  // Header status tracks the cards on screen, including retries after a flow has finished.
  const flowStatus = useMemo(
    () =>
      deriveCanvasFlowHeaderStatus({
        nodes,
        edges,
        models,
        locale,
        isFlowRunning,
        wave: flowWaveProgress,
        settled: flowSettled,
        runFailureIds, waits,
      }),
    [nodes, edges, models, locale, isFlowRunning, flowWaveProgress, flowSettled, runFailureIds, waits],
  );

  const flowRevision = useRef(0);
  const refreshRuns = useCallback((project: Pick<CanvasProjectDto, 'activeFlowRuns' | 'activeFlowRun'>) => {
    flowRevision.current++;
    refreshBudget(project.activeFlowRun);
    setActiveFlowRuns(project.activeFlowRuns ?? (project.activeFlowRun?.status === 'running' ? [project.activeFlowRun] : []));
  }, [refreshBudget]);
  const registerRun = useCallback((run: NonNullable<CanvasProjectDto['activeFlowRun']>) => {
    flowRevision.current++;
    refreshBudget(run);
    setActiveFlowRuns(prev => [...prev.filter(r => r.flowRunId !== run.flowRunId), run]);
  }, [refreshBudget]);
  const starting = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState(new Set<string>());
  const busyIds = useMemo(() => new Set([...pendingIds, ...nodes.filter(n =>
    n.data.status === 'queued' || n.data.status === 'running').map(n => n.id)]), [nodes, pendingIds]);

  // Worker-driven multi-wave flow polling loop (survives page reloads & closed tabs).
  useEffect(() => {
    if (!isFlowRunning) return;
    let alive = true;
    let inFlight = false;

    const timer = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const revision = flowRevision.current;
        const res = await pollCanvasFlowAction(activeProjectIdRef.current);
        if (!alive || revision !== flowRevision.current) return;
        refreshRuns(res);
        syncWallet(res.creditUsd);

        for (const node of res.nodes) {
          if (node.type !== "model") continue;
          if (node.data.lastJobId) {
            jobOutputRef.current.set(node.id, {
              status: node.data.status ?? "idle",
              lastJobId: node.data.lastJobId,
              lastCostUsd: node.data.lastCostUsd,
              lastRefundJobId: node.data.lastRefundJobId,
              lastRefundedUsd: node.data.lastRefundedUsd,
              motionArtwork: node.data.motionArtwork,
              outputUrl: node.data.outputUrl,
              outputKind: node.data.outputKind,
              lastError: node.data.lastError,
            });
          }
        }
        const patch = flowPatch(res.nodes);
        setNodes(prev => patch.nodes(prev));
        setEdges(prev => patch.edges(prev));

        const run = res.activeFlowRun;
        if (!run || run.status !== "running") {
          setIsFlowRunning(false);
          if (run) {
            setFlowWaveProgress({ current: run.currentWave, total: run.totalWaves });
            setRunFailureIds([...(run.failedNodeIds ?? [])]);
            setFlowSettled(run.status === "stopped" ? "stopped" : "finished");
          } else {
            setFlowWaveProgress(null);
            setRunFailureIds([]);
            setFlowSettled("stopped");
          }
          if (run?.status === "completed") {
            toast.success(isZh ? "整條工作流執行完成！" : "Workflow completed!");
          } else if (run?.status === "failed" && !run.creditBlocked) {
            toast.error(
              isZh
                ? `工作流結束，${run.failedNodeIds.length} 個節點失敗。請查看節點與帳戶紀錄。`
                : `Workflow finished with ${run.failedNodeIds.length} failed node(s). Check nodes and wallet history.`,
            );
          }
        } else {
          setFlowWaveProgress(prev => prev?.current === run.currentWave && prev.total === run.totalWaves
            ? prev : { current: run.currentWave, total: run.totalWaves });
          const failed = res.activeFlowRuns.flatMap(r => r.failedNodeIds);
          setRunFailureIds(prev => prev.length === failed.length && prev.every((id, i) => id === failed[i]) ? prev : [...failed]);
        }
      } catch {
        // Keep polling silently on transient network hiccups.
      } finally {
        inFlight = false;
      }
    }, JOB_POLL_INTERVAL_MS);

    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeProjectIdRef, isFlowRunning, isZh, jobOutputRef, refreshRuns, setEdges, setNodes, syncWallet]);

  // Worker-backed multi-wave Run Flow trigger; nodeIds limits it to one group.
  // rerunAll is the top Run Flow button: every model node generates again.
  const startFlowRun = useCallback(async (
    nodeIds?: string[],
    rerunAll = false,
    affectedOnly = false,
  ) => {
    const requested = nodeIds ?? nodesRef.current.map(n => n.id);
    if (requested.some(id => starting.current.has(id))) return;
    requested.forEach(id => starting.current.add(id));
    setPendingIds(new Set(starting.current));
    try {
      const currentEdges = toDomainEdges(edgesRef.current);
      const liveNodes = toDomainNodes(nodesRef.current);
      // Old-version previews (after a replan or an input edit) must be generated again.
      const rerunNodeIds = [
        ...new Set(
          [...outdatedNodeReasons(liveNodes, currentEdges).entries()]
            .filter(([, reason]) => reason === "inputs")
            .map(([id]) => id),
        ),
      ];
      const currentNodes = toDomainNodes(
        withRememberedJobOutputs(nodesRef.current, jobOutputRef.current),
      );

      let waves: string[][];
      try {
        waves = computeExecutionWaves(currentNodes, currentEdges);
      } catch {
        toast.error(isZh ? '無法執行。請檢查節點連線是否形成循環。' : 'Check the graph for circular connections before running.');
        return;
      }
      const locked = planLockRef.current.nodeIds;
      if (nodeIds) waves = waves.map((w) => w.filter((id) => nodeIds.includes(id))).filter((w) => w.length);
      if (affectedOnly && nodeIds?.some((id) => locked.has(id))) {
        toast.error(isZh ? "請先等待 Director 規劃完成，再更新受影響節點。" : "Wait for Director planning to finish before updating affected nodes.");
        return;
      }
      if (locked.size > 0) waves = waves.map((w) => w.filter((id) => !locked.has(id))).filter((w) => w.length);
      if (waves.length === 0) return;
      const limitTo = nodeIds || locked.size > 0 ? waves.flat() : undefined;

      // Only cancel after validation; a blocked run must not discard the pending save.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const res = await runCanvasFlowAction({
        ...{ before: deps.getBeforeGraph() },
        canvasId: activeProjectIdRef.current,
        nodes: currentNodes,
        edges: currentEdges,
        viewport: viewportRef.current,
        ...(limitTo ? { nodeIds: limitTo } : {}),
        ...(rerunAll ? { rerunAll: true } : {}),
        ...(affectedOnly ? { affectedOnly: true } : {}),
        ...(rerunNodeIds.length > 0 ? { rerunNodeIds } : {}),
      });
      if (!res.ok) {
        if (!budget.handleFailure(res, waves.flat())) toast.error(formatCanvasJobError(undefined, res.error, isZh));
        return;
      }
      setSaveStatus("saved");
      syncWallet(res.creditUsd);
      registerRun(res.activeFlowRun);
      budget.accepted(waves.flat());
      setIsFlowRunning(true);
      setFlowSettled(null);
      setRunFailureIds([...(res.activeFlowRun.failedNodeIds ?? [])]);
      setFlowWaveProgress({
        current: res.activeFlowRun.currentWave,
        total: res.activeFlowRun.totalWaves,
      });
    } catch {
      toast.error(formatCanvasJobError(undefined, 'SUBMISSION_UNKNOWN', isZh));
    } finally {
      requested.forEach(id => starting.current.delete(id));
      setPendingIds(new Set(starting.current));
    }
  }, [budget, registerRun, syncWallet, isZh, activeProjectIdRef, deps, edgesRef, jobOutputRef, nodesRef, planLockRef, saveTimerRef, setSaveStatus, viewportRef]);

  const handleRunFlow = useCallback(() => void startFlowRun(undefined, true), [startFlowRun]);
  const handleUpdateAffected = useCallback(
    (nodeIds: string[]) => startFlowRun(nodeIds, false, true),
    [startFlowRun],
  );

  // Run group: only the group's model nodes run, in dependency order.
  const handleRunGroup = useCallback(
    (groupId: string) => {
      if (planLockRef.current.groupIds.has(groupId)) return;
      const group = groups.find((g) => g.id === groupId);
      if (!group) return;
      const members = new Set(group.memberIds);
      const runnable = nodesRef.current
        .filter((n) => members.has(n.id) && n.type === "model" && !isScroDirectorNode(n))
        .map((n) => n.id);
      if (runnable.length === 0) return;
      void startFlowRun(runnable);
    },
    [groups, startFlowRun, nodesRef, planLockRef],
  );

  const handleStopRun = useCallback(async (flowRunId: string) => {
    try {
      await stopCanvasFlowAction(activeProjectIdRef.current, flowRunId);
      // Keep polling to reconcile other runs and already submitted jobs.
      flowRevision.current++;
      setActiveFlowRuns(prev => prev.filter(run => run.flowRunId !== flowRunId));
      toast.info(isZh ? '已停止群組後續波次' : 'Stopped remaining group waves');
    } catch {
      toast.error(isZh ? '無法停止群組' : 'Could not stop group');
    }
  }, [activeProjectIdRef, isZh]);

  const handleStopFlow = useCallback(async () => {
    const revision = flowRevision.current;
    try {
      // Stop the visible runs only, including groups in the secondary slots.
      await Promise.all(activeFlowRuns.map(run => stopCanvasFlowAction(activeProjectIdRef.current, run.flowRunId)));
    } catch {
      toast.error(isZh ? '無法停止工作流' : 'Could not stop flow');
      return;
    }
    if (revision !== flowRevision.current) return;
    flowRevision.current++;
    setActiveFlowRuns([]);
    setIsFlowRunning(false);
    setFlowWaveProgress(null);
    setRunFailureIds([]);
    setFlowSettled("stopped");
    // Clear waiting nodes that never received a job (e.g. startCanvasNodeAfterUpstream) so they don't stay queued.
    setNodes((prev) =>
      prev.map((n) => {
        if (n.type !== "model" || n.data.status !== "queued" || !activeFlowRuns.some(run => run.nodeIds?.includes(n.id))) return n;
        const remembered = jobOutputRef.current.get(n.id);
        const hasLiveJob = Boolean(
          n.data.lastJobId &&
            remembered &&
            remembered.lastJobId === n.data.lastJobId &&
            (remembered.status === "queued" || remembered.status === "running"),
        );
        if (hasLiveJob) return n;
        return {
          ...n,
          data: {
            ...n.data,
            status: n.data.outputUrl?.trim() ? "completed" : "idle",
            lastError: undefined,
          },
        };
      }),
    );
    toast.info(isZh ? "已停止後續波次執行" : "Stopped remaining flow waves");
  }, [activeFlowRuns, activeProjectIdRef, isZh, jobOutputRef, setNodes]);

  return {
    activeFlowRuns, waits, busyIds, refreshRuns, registerRun, handleStopRun,
    isFlowRunning,
    flowWaveProgress,
    setIsFlowRunning,
    setFlowWaveProgress,
    setFlowSettled,
    setRunFailureIds,
    budget,
    flowStatus: terminal && !isFlowRunning && flowStatus && !flowStatus.counts &&
      (budget.recovery || terminal.ids.some(id => nodes.some(node => node.id === id && node.data.status === 'failed'))) ? {
      ...flowStatus, status: 'failed' as const, scope: 'flow' as const, creditBlocked: true,
    } : flowStatus,
    startFlowRun,
    handleRunFlow,
    handleUpdateAffected,
    handleRunGroup,
    handleStopFlow,
  };
}
