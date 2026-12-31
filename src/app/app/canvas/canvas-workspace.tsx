"use client";

// Main interactive node canvas workspace (/app/canvas) powered by @xyflow/react.
// Handles local/library drag-and-drop, typed connection guardrails, 800ms debounced
// MongoDB auto-save, 3s active-job polling, live USD balance updates, and multi-wave Run Flow.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDeferredCanvasAssets } from './workspace/use-deferred-canvas-assets';
import { handleCanvasMediaPlay } from './workspace/canvas-media-playback';
import { appendVariationGraph, canVaryVideo, stageVideoVariations, variationScopeMatches, type VideoVariations } from './workspace/video-variations';
import { upstreamRerunIds } from '@/service/canvas/core/upstream';
import { CanvasRunPreview } from './canvas-run-preview';
import { CanvasCreditTopupDialog } from './canvas-credit-topup-dialog';
import { canvasTopupPaidHint } from './workspace/canvas-credit-topup';
import { sameInputs } from './workspace/save-pair';
import { useRouter, useSearchParams } from "next/navigation";
import { canvasDashboardHref, canvasPageHref } from "./canvas-href";
import { QuickRunPanel } from './quick-run-panel';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import './agent/agent-invite.css';
import { toast } from "sonner";
import { track } from "@/presentation/components/analytics/track";
import type { CanvasViewport } from "@/model/canvas";
import { recordCanvasOpenAction, refreshCanvasModelsAction } from "@/presentation/actions/canvas";
import { notifyCreditsChanged } from "@/presentation/components/app/billing/credits-changed";
import { useI18n } from "@/presentation/components/i18n-provider";
import { BLUEPRINT_COST_USD } from "@/service/production-plan";
import type { PublicCharacter } from "@/presentation/serialize";
import { type CanvasModelSpec, findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import {
  addContextRef,
  contextMenuChoices,
  removeContextRef,
  type CanvasAgentContextRef,
  type ContextMenuChoice,
} from "@/service/canvas-agent/context-block";
import { dropExpandedPlanners, isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { withoutDirectorCharacterEdges } from "@/service/canvas/directors/explainer-director";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";
import { ScroGroupDialogs } from "@/app/app/canvas/scro-group-dialogs";
import { CanvasGroupActionsContext } from "@/app/app/canvas/groups/group-actions-context";
import { type DisplayNode, GROUP_FRAME_TYPE, groupIdFromFrameId } from "@/app/app/canvas/groups/group-frames";
import { GroupSelectionBar } from "@/app/app/canvas/groups/group-selection-bar";
import { PlanLockProvider } from "@/app/app/canvas/nodes/director-plan-lock";
import { directorPlanningLocks } from "@/service/canvas/directors/director-plan-lock";
import { ReplanBeforeRunDialog, type ReplanBeforeRunItem } from "@/app/app/canvas/replan-before-run-dialog";
import { CanvasNodeMenu } from "@/app/app/canvas/canvas-node-menu";
import { useCanvasGroups } from "@/app/app/canvas/groups/use-canvas-groups";
import { useSwapDirectorGroupSync } from "@/app/app/canvas/groups/use-swap-director-groups";
import type {
  CanvasLibraryAssetsResult,
  CanvasProjectDto,
  CanvasProjectSummaryDto,
} from "@/model/canvas-dto";
import type { CanvasFolderDto } from "@/model/canvas-dto";
import type { CanvasAgentMessageDto } from "@/model/canvas-agent";
import { CanvasNodeShortcuts, type NodeShortcutTarget } from './canvas-node-shortcuts';
import { CanvasAgentNavigationProvider } from "./agent/canvas-agent-navigation";
import { buildNavigator, statusColors } from './node-navigator';
import { useNodeNavigator } from './use-node-navigator';
import { useExecutionMonitor } from './workspace/use-execution-monitor';
import { CanvasNodeNavigator } from './canvas-node-navigator';
import { CanvasNodeActivity } from './canvas-node-activity';
import { canvasModelDisplayName } from '@/service/canvas/catalog/model-names';
import { recoveringDependencyIds } from '@/service/canvas/core/upstream-recovery';
import { CanvasAgentStatusContext } from './agent/canvas-agent-status-context';
import { CanvasAgentDock } from "@/app/app/canvas/agent/canvas-agent-dock";
import { generateSequenceBroll } from "@/app/app/canvas/timeline/sequence-broll-workflow";
import type { BrollGenerationRequest } from "@/app/app/canvas/timeline/sequence-broll-model";
import { planSequenceEdit } from '@/presentation/actions/sequence-ai';
import { SequenceTimelineDrawer } from "@/app/app/canvas/timeline/sequence-timeline-drawer";
import { useSequenceTimeline } from "@/app/app/canvas/timeline/use-sequence-timeline";
import { CanvasLightbox } from "@/app/app/canvas/canvas-lightbox";
import { CanvasSidebar } from "@/app/app/canvas/canvas-sidebar";
import { CanvasFitViewButton } from "@/app/app/canvas/canvas-fit-view-button";
import { CanvasAutoLayoutButton } from "./canvas-auto-layout-button";
import { autoLayoutCanvas, readyForAgentLayout } from "./workspace/canvas-auto-layout";
import { useAnimatedAutoLayout } from "./workspace/use-animated-auto-layout";
import { CanvasMultiSelectMenu } from "@/app/app/canvas/canvas-multi-select-menu";
import { CanvasSelectionBox } from "@/app/app/canvas/canvas-selection-box";
import { CANVAS_DEFAULT_EDGE_OPTIONS, CANVAS_EDGE_TYPES } from "@/app/app/canvas/canvas-edge-delete-button";
import { useCanvasModifierSelection } from "@/app/app/canvas/use-canvas-modifier-selection";
import "@/app/app/canvas/canvas-multi-select.css";
import "@/app/app/canvas/canvas-node-categories.css";
import { nodeCategoryColor } from "@/app/app/canvas/nodes/node-category-colors";
import { CanvasPendingInvitations } from "./canvas-pending-invitations";
import { CanvasCollaborators } from "./canvas-collaborators";
import { CanvasTopbar, type SaveStatus } from "@/app/app/canvas/canvas-topbar";
import { CanvasBudgetDialog } from './canvas-budget-dialog';
import { budgetPrompt } from './workspace/budget-recovery';
import { useCanvasFlow } from "@/app/app/canvas/workspace/use-canvas-flow";
import { useCanvasGenerationNotices } from "./workspace/use-canvas-generation-notices";
import { useCanvasJobs } from "@/app/app/canvas/workspace/use-canvas-jobs";
import { useCanvasLibrary } from "@/app/app/canvas/workspace/use-canvas-library";
import { useCanvasAgentReplay } from "@/app/app/canvas/workspace/use-canvas-agent-replay";
import { useCanvasDirectors } from "@/app/app/canvas/workspace/use-canvas-directors";
import { CanvasHistoryPanel } from './canvas-history-panel';
import { CanvasRightRail, type CanvasDrawer } from './canvas-right-rail';
import { CanvasExportPanel } from './canvas-export-panel';
import { Activity, memo } from 'react';
import dynamic from 'next/dynamic';

const ScdlEditorPanel = memo(
  dynamic(() => import('./scdl/scdl-editor-panel').then(m => m.ScdlEditorPanel)),
  // Activity retains the editor. Skip graph updates until the drawer reopens.
  (_, next) => next.drawerOpen === false,
);
import { useSharedCanvasRefresh } from "./workspace/use-shared-canvas-refresh";
import { applyCanvasFlowRefresh } from './workspace/canvas-flow-refresh';
import { usePersonalCanvasViewport } from "./workspace/use-personal-canvas-viewport";
import { useCanvasDocument } from "@/app/app/canvas/workspace/use-canvas-document";
import { useCanvasCharacterBlueprint } from "@/app/app/canvas/workspace/use-canvas-character-blueprint";
import { useCanvasOutfits } from "@/app/app/canvas/workspace/use-canvas-outfits";
import { useCanvasProxies } from "@/app/app/canvas/workspace/use-canvas-proxies";
import { useCanvasPaneDrop } from "@/app/app/canvas/workspace/use-canvas-pane-drop";
import { guardCanvasHistorySwipe } from "@/app/app/canvas/workspace/canvas-gesture-guard";
import { reservedFlowNodes } from './groups/group-run-state';
import { pendingFlowWriters } from '@/service/canvas/core/execution-monitor';
import { useCanvasGroupActions } from "@/app/app/canvas/groups/use-canvas-group-actions";
import { FAILED_EDGE_STROKE } from "@/app/app/canvas/workspace/canvas-timing";
import {
  toDomainEdges,
  toDomainNodes,
  toFlowEdges,
  toFlowNodes,
  type FlowNode,
  type RememberedJobOutput,
} from "@/app/app/canvas/workspace/canvas-graph-state";
import { CanvasConnectionPicker } from './canvas-connection-picker';
import { smartChoices, type SmartAnchor, type SmartChoice } from './workspace/smart-connection';
import { suggestInputConnections } from './nodes/missing-input-connections';
import type { CanvasEdge } from '@/model/canvas';
import { CanvasAgentGuide } from './agent/canvas-agent-guide';
import { CanvasEmptyWelcome } from "@/app/app/canvas/canvas-empty-welcome";
import { CanvasSwitchOverlay } from "@/app/app/canvas/canvas-switch-overlay";
import { withoutModelSettingsEdges } from "@/service/canvas/core/settings/registry";
import { outdatedNodeReasons } from "@/service/canvas/core/stale-outputs";
import { type CanvasLightboxItem, CanvasNodeActionsContext } from "@/app/app/canvas/nodes/port-colors";

import { CANVAS_NODE_TYPES as NODE_TYPES } from './canvas-node-types';


export function CanvasWorkspace(props: {
  initialProject: CanvasProjectDto;
  initialProjects: CanvasProjectSummaryDto[];
  initialModels: CanvasModelSpec[];
  initialAssets: CanvasLibraryAssetsResult;
  initialCreditUsd: number;
  initialCreditLimitUsd: number;
  initialAgentMessages: CanvasAgentMessageDto[];
  initialAgentHasMore?: boolean;
}) {
  return (
    <ReactFlowProvider>
      <CanvasAgentNavigationProvider><CanvasWorkspaceInner {...props} /></CanvasAgentNavigationProvider>
    </ReactFlowProvider>
  );
}

function CanvasWorkspaceInner({
  initialProject,
  initialProjects,
  initialModels,
  initialAssets,
  initialCreditUsd,
  initialCreditLimitUsd,
  initialAgentMessages,
  initialAgentHasMore,
}: {
  initialProject: CanvasProjectDto;
  initialProjects: CanvasProjectSummaryDto[];
  initialModels: CanvasModelSpec[];
  initialAssets: CanvasLibraryAssetsResult;
  initialCreditUsd: number;
  initialCreditLimitUsd: number;
  initialAgentMessages: CanvasAgentMessageDto[];
  initialAgentHasMore?: boolean;
}) {
  const { locale } = useI18n();
  const router = useRouter();
  const search = new URLSearchParams(useSearchParams().toString());
  const quick = search.get('quick') === '1';
  search.delete('quick');
  const dashboardHref = canvasDashboardHref(search);
  const isZh = locale === "zh-Hant" || locale === "zh-Hans";
  const reactFlow = useReactFlow<DisplayNode, Edge>();

  const [projects, setProjects] = useState<CanvasProjectSummaryDto[]>(initialProjects);
  const [folders, setFolders] = useState<CanvasFolderDto[]>([]);
  const activeProjectId = initialProject.id;
  const personalViewport = usePersonalCanvasViewport(activeProjectId);
  const [activeTitle, setActiveTitle] = useState(initialProject.title);
  const [models, setModels] = useState<CanvasModelSpec[]>(initialModels);
  const modelsRef = useRef(models);
  const [assets, setAssets] = useDeferredCanvasAssets(initialAssets);
  const [creditUsd, setCreditUsd] = useState(initialCreditUsd);
  const [creditTopup, setCreditTopup] = useState<{ nodeId?: string; requiredUsd?: number; availableUsd?: number } | null>(null);
  const [drawer,setDrawer]=useState<CanvasDrawer|null>(null);
  const [showAgentGuide, setShowAgentGuide] = useState(false);
  useEffect(() => {
    if (drawer === 'assistant') track('assistant_opened');
  }, [drawer]);
  useEffect(() => {
    // Open the right assistant on each new blank canvas, never in Quick Run.
    if (quick || initialProject.role !== 'owner' || initialProject.nodes.length || initialAgentMessages.length) return;
    const key = `scro.canvasAgent.welcomed:${activeProjectId}`;
    const frame = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, '1');
      } catch { return; } // Don't repeatedly open the drawer when storage is blocked.
      setDrawer(current => current ?? 'assistant');
      setShowAgentGuide(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [quick, initialProject, initialAgentMessages, activeProjectId]);
  const [unread,setUnread]=useState(0);
  const [contextRefs, setContextRefs] = useState<CanvasAgentContextRef[]>([]);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [shortcut,setShortcut] = useState<{target:NodeShortcutTarget; reference:string; seq:number}|null>(null);
  function pickShortcut(id:string,target:NodeShortcutTarget) {
    const groupId=groupIdFromFrameId(id);
    const group=groupId ? groupsApi.groups.find(g=>g.id===groupId) : undefined;
    const node=nodesRef.current.find(n=>n.id===id);
    if((!node || node.data.mediaUpload) && !group)return;
    setDrawer(target);
    setShortcut(prev=>({target,reference:`[${group?'group':'node'}:${group?.id??id}]`,seq:(prev?.seq??0)+1}));
  }
  const [nodeMenu, setNodeMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [previewRun, setPreviewRun] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<{ text: string }>();
  const [variations, setVariations] = useState<(VideoVariations & { canvasId: string }) | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);
  // True while another canvas is opening, until this workspace unmounts.
  const [isSwitchingProject, setIsSwitchingProject] = useState(false);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [lightbox, setLightbox] = useState<CanvasLightboxItem | null>(null);
  const [initialGraph] = useState(() => {
    const dropped = dropExpandedPlanners(initialProject);
    const edges = withoutModelSettingsEdges(
      dropped.nodes,
      withoutDirectorCharacterEdges(dropped.nodes, dropped.edges),
    ).edges;
    return { ...dropped, edges };
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(
    toFlowNodes(initialGraph.nodes),
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    toFlowEdges(initialGraph.edges, initialGraph.nodes, initialModels),
  );
  // Refs hold latest graph state so async Run Flow waves and autosave never read stale closures.
  const nodesRef = useRef<FlowNode[]>(nodes);
  // Ignore hydration and restored previews. Observe both single jobs and flow polling.
  const previousNodes = useRef(nodes);
  useEffect(() => {
    const previous = new Map(previousNodes.current.map(node => [node.id, node.data]));
    previousNodes.current = nodes;
    const added = nodes.filter(node => !previous.has(node.id));
    if (added.length) track('node_added', { count: added.length });
    for (const { id, data } of nodes) {
      const before = previous.get(id);
      if (!before || !data.lastJobId || data.status !== 'completed' ||
          (before.status !== 'running' && before.status !== 'queued' && before.lastJobId === data.lastJobId)) continue;
      void import('@/presentation/actions/canvas-milestone').then(({ recordCanvasMilestone }) =>
        recordCanvasMilestone('first_generation_completed', data.lastJobId)
      ).then(first => {
        if (!first || initialCreditLimitUsd > 0) return;
        toast.success(isZh ? '生成完成！想再試一個版本嗎？' : 'Generation complete. Want to try another version?', {
          duration: 6500, closeButton: true,
          action: { label: isZh ? '加值' : 'Add credits', onClick: () => { window.open('/app/usage', '_blank', 'noopener,noreferrer'); } },
        });
      }).catch(() => undefined);
    }
  }, [nodes, initialCreditLimitUsd, isZh]);
  const edgesRef = useRef<Edge[]>(edges);
  const jobOutputRef = useRef(new Map<string, RememberedJobOutput>());
  const viewportRef = useRef<CanvasViewport>(initialProject.viewport);
  const activeProjectIdRef = useRef(activeProjectId);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Run hooks are created before the document hook; resolve its latest baseline at click time.
  const runBeforeGraphRef = useRef(() => initialGraph);
  // Groups mark the canvas dirty before scheduleAutosave exists below, so they call it through a ref.
  const autosaveRef = useRef<() => void>(() => {});
  const requestAutosave = useCallback(() => autosaveRef.current(), []);
  const groupsApi = useCanvasGroups({
    initialGroups: initialProject.groups ?? [],
    nodes,
    setNodes,
    scheduleAutosave: requestAutosave,
  });
  const { snapshotGroups, splitNodeChanges, addGroup, updateGroups, resetGroups } = groupsApi;

  useEffect(() => {
    modelsRef.current = models;
  }, [models]);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);
  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  // Count mounted editors, not route prefetches or Strict Mode effect replays.
  const lastOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastOpenedRef.current === activeProjectId) return;
    lastOpenedRef.current = activeProjectId;
    void recordCanvasOpenAction(activeProjectId).catch(() => {
      // History is best-effort and must not interrupt editing.
    });
  }, [activeProjectId]);

  const domainNodes = useMemo(() => toDomainNodes(nodes), [nodes]);
  const domainEdges = useMemo(() => toDomainEdges(edges), [edges]);
  // Wires leaving a failed node render red; the saved edge style is left untouched.
  const displayEdges = useMemo(() => {
    const failed = new Set(nodes.filter((n) => n.data.status === "failed").map((n) => n.id));
    if (failed.size === 0) return edges;
    return edges.map((e) =>
      failed.has(e.source)
        ? { ...e, style: { ...e.style, stroke: FAILED_EDGE_STROKE } }
        : e,
    );
  }, [nodes, edges]);
  // Nodes whose preview is an old version, shown with a "needs regenerating" badge.
  // Card inputs ignore coordinates. Saving, export and layout still use live positions.
  const [cardInputs, setCardInputs] = useState(domainNodes);
  if (!sameInputs(cardInputs, domainNodes)) setCardInputs(domainNodes);
  useCanvasGenerationNotices(activeProjectId, activeTitle, cardInputs, models);
  const outdatedNodes = useMemo(() => outdatedNodeReasons(cardInputs, domainEdges), [cardInputs, domainEdges]);
  const { navigatorOpen, openNavigator, closeNavigator, focusRows } = useNodeNavigator(activeProjectId, updateGroups);
  const modelNames = useMemo(() => new Map(models.map(model => [model.id, canvasModelDisplayName(model, locale)])), [models, locale]);
  // Rows a Director is still building cannot be edited, moved, run, or rewired.
  const planLocks = useMemo(
    () => directorPlanningLocks(nodes, groupsApi.groups),
    [nodes, groupsApi.groups],
  );
  const planLockRef = useRef(planLocks);
  useEffect(() => {
    planLockRef.current = planLocks;
  }, [planLocks]);
  // A Run whose Director changed waits on this confirm; confirmed runs wait for the Replan by Director id.
  const [replanRun, setReplanRun] = useState<{
    nodeId: string;
    directorId: string;
    nodeLabel: string;
    affected: ReplanBeforeRunItem[];
  } | null>(null);
  const runAfterReplanRef = useRef(new Map<string, string>());
  const [replannedRunId, setReplannedRunId] = useState<string | null>(null);
  const flowNodes = useMemo(() => {
    return groupsApi.displayNodes.map((node) => {
      if (node.type === GROUP_FRAME_TYPE) {
        if (!planLocks.groupIds.has(node.data.group.id)) return node;
        return { ...node, draggable: false, data: { ...node.data, planLocked: true } };
      }
      const styled = { ...node, className: `${node.className ?? ""} scro-category-node`, style: { ...node.style, "--node-category-color": nodeCategoryColor(node.type, node.data, models) } };
      if (!planLocks.nodeIds.has(node.id)) return styled;
      return { ...styled, draggable: false, connectable: false, deletable: false };
    });
  }, [groupsApi.displayNodes, planLocks, models]);
  const flowEdges = useMemo(() => {
    const selectedIds = new Set(flowNodes.filter((node) => node.selected).map((node) => node.id));
    return displayEdges.map((edge) => {
      const connected = selectedIds.has(edge.source) || selectedIds.has(edge.target);
      const locked = planLocks.nodeIds.has(edge.source) || planLocks.nodeIds.has(edge.target);
      // Selection highlights connected wires without changing their saved colors or running animation.
      return {
        ...edge,
        ...(locked ? { deletable: false, reconnectable: false } : {}),
        animated: connected || edge.animated,
        style: {
          ...edge.style,
          ...(selectedIds.size > 0 ? { opacity: connected ? 1 : 0.25 } : {}),
          ...(connected ? {
            strokeWidth: 4,
            filter: `drop-shadow(0 0 4px ${edge.style?.stroke ?? "#c6f24b"})`,
          } : {}),
        },
      };
    });
  }, [displayEdges, flowNodes, planLocks]);

  // A new library character shows up in the Assets list without waiting for a reload.
  const rememberCharacter = useCallback((character: PublicCharacter) => {
    const version = character.versions[0];
    const url =
      character.previewUrl ||
      version?.portraitUrl ||
      version?.referenceImageUrl ||
      version?.blueprintUrl ||
      null;
    setAssets((prev) => {
      const option = {
        id: character.id,
        name: character.name,
        ...(url ? { previewUrl: url } : {}),
        ...(version?.portraitUrl ? { portraitUrl: version.portraitUrl } : {}),
        ...(version?.profileUrl ? { fullBodyUrl: version.profileUrl } : {}),
      };
      const characters = url
        ? [
            {
              id: character.id,
              source: "character" as const,
              name: character.name,
              mediaKind: "image" as const,
              url,
              thumbnailUrl: url,
              createdAt: character.createdAt,
            },
            ...prev.characters.filter((item) => item.id !== character.id),
          ]
        : prev.characters;
      return {
        ...prev,
        characters,
        characterOptions: [
          option,
          ...(prev.characterOptions ?? []).filter((item) => item.id !== character.id),
        ],
      };
    });
  }, [setAssets]);

  // A character created from the Assets icons joins the sidebar list immediately.
  const onCharacterCreated = useCallback(
    (character: PublicCharacter) => {
      rememberCharacter(character);
      setCreditUsd((current) => {
        const next = Math.max(0, current - BLUEPRINT_COST_USD);
        notifyCreditsChanged({
          creditUsd: next,
          creditLimitUsd: initialCreditLimitUsd,
          subscribed: initialCreditLimitUsd > 0,
        });
        return next;
      });
    },
    [initialCreditLimitUsd, rememberCharacter],
  );

  const syncWallet = useCallback(
    (nextCreditUsd?: number) => {
      if (typeof nextCreditUsd !== "number" || !Number.isFinite(nextCreditUsd)) return;
      setCreditUsd(nextCreditUsd);
      notifyCreditsChanged({
        creditUsd: nextCreditUsd,
        creditLimitUsd: initialCreditLimitUsd,
        subscribed: initialCreditLimitUsd > 0,
      });
    },
    [initialCreditLimitUsd],
  );

  const {
    isFlowRunning,
    flowWaveProgress,
    setIsFlowRunning,
    setFlowWaveProgress,
    setFlowSettled,
    setRunFailureIds,
    flowStatus, budget,
    startFlowRun,
    handleUpdateAffected,
    handleRunGroup,
    handleStopFlow,
    activeFlowRuns, waits, busyIds, refreshRuns, registerRun, handleStopRun,
  } = useCanvasFlow({
    getBeforeGraph: () => runBeforeGraphRef.current(),
    initialFlowRun: initialProject.activeFlowRun,
    initialFlowRuns: initialProject.activeFlowRuns,
    cardInputs, domainEdges, domainNodes,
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
    groups: groupsApi.groups,
  });

  const {
    saveBeforeLeaving, withAgentSave, acceptGraph, acceptRefresh, readGraph, applyScdl, getAcknowledgedGraph, historyRefreshKey, restoreHistoryVersion,
    scheduleAutosave, saveAgentLayout,
    applyPendingGroupLayout,
    pendingGroupLayoutRef,
    handleNodesChange,
    handleEdgesChange,
    markStale,
    onUpdateNodeData,
    onDeleteNode,
    onCopyNode,
    onSwapModel,
    onReorderTargetEdges,
    isValidConnection,
    handleConnect,
    getCenterPosition,
    placeScroGroup,
    addModelNodeAt,
    addAssetNodeAt,
    addSettingsNode,
    addPromptNode,
    uploadAndPlaceFiles,
    scroDialog,
    setScroDialog,
  } = useCanvasDocument({
    initialGraph:initialProject,
    initialUpdatedAt: initialProject.updatedAt,
    resetGroups,
    models,
    isZh,
    setNodes,
    setEdges,
    setProjects,
    setSaveStatus,
    saveStatus,
    setIsUploading,
    nodesRef,
    edgesRef,
    jobOutputRef,
    viewportRef,
    activeProjectIdRef,
    saveTimerRef,
    autosaveRef,
    planLockRef,
    reactFlow,
    snapshotGroups,
    addGroup,
    splitNodeChanges,
    onNodesChange,
    onEdgesChange,
  });

  const fitLayout = useCallback(() => {
    void reactFlow.fitView({ padding: 0.2, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250 });
  }, [reactFlow]);
  const { animateLayout, isAnimating: isLayoutAnimating } = useAnimatedAutoLayout({
    canvasId: activeProjectId,
    setNodes,
    onComplete: () => { scheduleAutosave(); fitLayout(); },
  });

  useSwapDirectorGroupSync({
    nodes: domainNodes,
    edges: domainEdges,
    snapshotGroups,
    updateGroups,
  });

  const lastSharedSnapshotRef = useRef<CanvasProjectDto | null>(null);
  const acceptSharedRefresh = useCallback((project: CanvasProjectDto) => {
    // Callback changes from local edits must not replay an older idle snapshot.
    if (lastSharedSnapshotRef.current === project) return;
    lastSharedSnapshotRef.current = project;
    acceptRefresh(project);
    refreshRuns(project);
    applyCanvasFlowRefresh(project.activeFlowRun, { setIsFlowRunning, setFlowWaveProgress, setFlowSettled, setRunFailureIds });
  }, [acceptRefresh, refreshRuns, setIsFlowRunning, setFlowWaveProgress, setFlowSettled, setRunFailureIds]);
  useSharedCanvasRefresh(initialProject, acceptSharedRefresh);
  useEffect(() => { runBeforeGraphRef.current = getAcknowledgedGraph; }, [getAcknowledgedGraph]);

  const flowNodeIds = useMemo(() => reservedFlowNodes(activeFlowRuns), [activeFlowRuns]);
  const pendingWriterIds = useMemo(() => new Set(pendingFlowWriters(activeFlowRuns).keys()), [activeFlowRuns]);
  const onResolveWait = useExecutionMonitor(activeProjectId, waits, isZh, openNavigator);
  const nodeIndex = useMemo(() => buildNavigator(cardInputs, groupsApi.groups, modelNames, outdatedNodes,
    recoveringDependencyIds(cardInputs, domainEdges), waits), [cardInputs, groupsApi.groups, modelNames, outdatedNodes, domainEdges, waits]);
  const { onRunNode } = useCanvasJobs({
    getBeforeGraph: getAcknowledgedGraph,
    nodes,
    flowNodeIds, registerRun,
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
    onInsufficientCredit: setCreditTopup,
  });

  const {
    onPlanExplainer,
    requestRunNode,
    cancelReplanRun,
    confirmReplanRun,
    closeScroDialog,
    insertScroGroup,
    canvasMedia,
    handleBuildScroDirector,
    startDirectorPlan,
  } = useCanvasDirectors({
    nodes,
    models,
    isZh,
    setNodes,
    setEdges,
    scheduleAutosave,
    nodesRef,
    edgesRef,
    jobOutputRef,
    viewportRef,
    activeProjectIdRef,
    planLockRef,
    onRunNode,
    replanRun,
    setReplanRun,
    runAfterReplanRef,
    setReplannedRunId,
    placeScroGroup,
    applyPendingGroupLayout,
    snapshotGroups,
    updateGroups,
    addGroup,
    scroDialog,
    setScroDialog,
    pendingGroupLayoutRef,
  });

  const {
    groupContextValue,
    selectionHitsPlanning,
    groupSelectedNodes,
    ungroupSelectedNodes,
    selectionInGroup,
    selectionIsOneGroup,
  } = useCanvasGroupActions({
    groupsApi,
    planLocks,
    planLockRef,
    isZh,
    isFlowRunning,
    handleRunGroup,
    activeFlowRuns, busyIds, handleStopRun,
    markStale,
    setNodes,
    setEdges,
    edgesRef,
  });

  const {
    handleSelectProject,
    handleCreateProject,
    handleRenameProject,
    handleCreateFolder,
    handleRenameFolder,
    handleDeleteFolder,
    handleMoveProject,
    handleDeleteProject,
    handleApplyTemplate,
    handleStartTask,
  } = useCanvasLibrary({
    isZh,
    router,
    reactFlow,
    projects,
    setProjects,
    setFolders,
    setIsSwitchingProject,
    setIsCreatingProject,
    setActiveTitle,
    setNodes,
    setEdges,
    activeProjectIdRef,
    nodesRef,
    models,
    scheduleAutosave,
    getCenterPosition,
  });

  const [agentLayout, requestLayout] = useState<string | null>(null);
  const { sendAgentTurn, undoAgentTurn, confirmAgentExecution } = useCanvasAgentReplay({
    canvasId:activeProjectId, models, withAgentSave, acceptGraph, readGraph, startDirectorPlan,
    requestLayout,
  });
  useEffect(() => {
    if (!agentLayout || isFlowRunning || isLayoutAnimating || isSwitchingProject || planLocks.nodeIds.size) return;
    if (!readyForAgentLayout(flowNodes)) return;
    // Let resized cards report their new dimensions before packing the whole canvas.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        requestLayout(null);
        if (!nodes.length) return;
        saveAgentLayout(agentLayout, current => autoLayoutCanvas(current, edges, groupsApi.groups));
        requestAnimationFrame(fitLayout);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [agentLayout, isFlowRunning, isLayoutAnimating, isSwitchingProject, planLocks, flowNodes, nodes.length, edges, groupsApi.groups,
    saveAgentLayout, fitLayout]);

  const handleRefreshModels = useCallback(async () => {
    setIsRefreshingModels(true);
    try {
      const res = await refreshCanvasModelsAction();
      setModels(res.models);
      toast.success(isZh ? "已更新模型狀態" : "Model status refreshed");
    } catch {
      toast.error(isZh ? "更新模型清單失敗" : "Failed to refresh models");
    } finally {
      setIsRefreshingModels(false);
    }
  }, [isZh, setModels, setIsRefreshingModels]);

  // Runnable model nodes. Planner and Swap / Teleport director cards never run in a flow.
  const flowModelCount = useMemo(() => {
    let count = 0;
    for (const node of nodes) {
      if (node.type !== "model" || !node.data.modelId) continue;
      const domain = { type: "model" as const, data: node.data };
      if (isExplainerPlannerNode(domain) || isScroDirectorNode(domain)) continue;
      if (!findCanvasModel(node.data.modelId, models)) continue;
      count += 1;
    }
    return count;
  }, [nodes, models]);

  const { isDraggingFile, handlePaneDragOver, handlePaneDragLeave, handlePaneDrop } = useCanvasPaneDrop({
    reactFlow,
    addModelNodeAt,
    addPromptNode,
    addSettingsNode,
    addAssetNodeAt,
    uploadAndPlaceFiles,
  });

  const { layoutNode, timelineNodeId, openTimeline, closeTimeline, copyFormat, convertConcat, setDirectorClipJoin } = useSequenceTimeline({
    models,
    isZh,
    setNodes,
    setEdges,
    nodesRef,
    edgesRef,
    snapshotGroups,
    updateGroups,
    scheduleAutosave,
  });

  const [avatarSlot, setAvatarSlot] = useState<HTMLDivElement | null>(null);
  const paneRootRef = useRef<HTMLDivElement>(null);
  const [connectionMenu, setConnectionMenu] = useState<{
    x: number; y: number; anchor: SmartAnchor; choices: SmartChoice[];
  } | null>(null);
  const closeConnectionMenu = useCallback(() => setConnectionMenu(null), []);

  function pickConnection(key: string) {
    closeConnectionMenu();
    if (!connectionMenu || isFlowRunning || isLayoutAnimating) return;
    const { anchor, choices } = connectionMenu;
    const previous = choices.find(c => c.key === key);
    if (!previous || planLockRef.current.nodeIds.has(anchor.nodeId)) return;
    // A collaborator can change the port or its capacity while the picker is open.
    const liveNodes = toDomainNodes(nodesRef.current);
    const liveEdges = toDomainEdges(edgesRef.current);
    const choice = smartChoices(anchor, previous.node.position, liveNodes, liveEdges, models, isZh).find(c => c.key === key);
    if (!choice) {
      toast.error(isZh ? '連接埠已變更，請重新連線' : 'Port changed. Please connect again.');
      return;
    }
    const { node, edge } = choice;
    const addedEdges = toFlowEdges([edge], [...liveNodes, node], models);
    setNodes(prev => [...prev, ...toFlowNodes([node])]);
    setEdges(prev => [...prev, ...addedEdges]);
    if (anchor.type === 'target') markStale([anchor.nodeId]);
    scheduleAutosave();
  }
  useEffect(() => {
    if (paneRootRef.current) return guardCanvasHistorySwipe(paneRootRef.current);
  }, []);
  const hiddenIds = useMemo(
    () => new Set(groupsApi.groups.filter((group) => group.collapsed).flatMap((group) => group.memberIds)),
    [groupsApi.groups],
  );
  const selectionKey = groupsApi.selectedIds.slice().sort().join("\0");
  const multiSelect = useCanvasModifierSelection({
    containerRef: paneRootRef,
    nodesRef,
    setNodes,
    screenToFlowPosition: (point) => reactFlow.screenToFlowPosition(point),
    getZoom: () => reactFlow.getViewport().zoom,
    lockedIds: planLocks.nodeIds,
    hiddenIds,
    selectionKey,
    selectedCount: groupsApi.selectedIds.length,
    onMoveEnd: scheduleAutosave,
  });
  const deleteSelectedNodes = useCallback(() => {
    const locked = planLockRef.current.nodeIds;
    for (const id of groupsApi.selectedIds) {
      if (!locked.has(id)) onDeleteNode(id);
    }
  }, [groupsApi.selectedIds, onDeleteNode]);
  const movableSelectionCount = groupsApi.selectedIds.filter((id) => !planLocks.nodeIds.has(id)).length;

  const { onGenerateOutfit } = useCanvasOutfits({ nodes, isZh, setNodes, scheduleAutosave, nodesRef, edgesRef });
  useCanvasProxies({ canvasId: activeProjectId, nodes, setNodes });
  const { onSaveCharacterBlueprint } = useCanvasCharacterBlueprint({
    isZh,
    models,
    setNodes,
    scheduleAutosave,
    nodesRef,
    edgesRef,
    onSaved: rememberCharacter,
  });

  // Runs the node a confirmed Replan was waiting for, after the new plan and unlocked rows render.
  useEffect(() => {
    if (!replannedRunId) return;
    // Cancel a pending continuation if a newer plan replaces it or the project closes.
    const timer = window.setTimeout(() => {
      setReplannedRunId(null);
      if (nodesRef.current.some((n) => n.id === replannedRunId)) void onRunNode(replannedRunId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [replannedRunId, onRunNode]);

  const [upstreamPreview, setUpstreamPreview] = useState<{
    canvasId: string; target: string; ids: string[];
  } | null>(null);
  const onRunUpstream = useCallback((target: string) => {
    const ids = upstreamRerunIds(toDomainNodes(nodesRef.current), toDomainEdges(edgesRef.current), target);
    if (ids.length) setUpstreamPreview({ canvasId: activeProjectIdRef.current, target, ids });
  }, [nodesRef, edgesRef, activeProjectIdRef]);

  const confirmUpstream = (ids: string[]) => {
    if (!upstreamPreview) return;
    setUpstreamPreview(null);
    const current = upstreamRerunIds(toDomainNodes(nodesRef.current), toDomainEdges(edgesRef.current), upstreamPreview.target);
    const scope = new Set(current);
    if (activeProjectIdRef.current !== upstreamPreview.canvasId || isLayoutAnimating || !ids.length ||
        ids.length !== scope.size || ids.some(id => !scope.has(id) || planLockRef.current.nodeIds.has(id) || flowNodeIds.has(id))) {
      toast.error(isZh ? '畫布已變更或忙碌中，請重新預覽。' : 'Canvas changed or busy. Preview again.');
      return;
    }
    // Force fresh intermediates only inside the explicitly confirmed list.
    void startFlowRun(ids, true);
  };

  const confirmVariations = (ids: string[]) => {
    if (!variations) return;
    setVariations(null);
    const live = toDomainNodes(nodesRef.current);
    if (activeProjectIdRef.current !== variations.canvasId || isFlowRunning || isLayoutAnimating || planLockRef.current.nodeIds.size ||
        !canVaryVideo(live.find(n => n.id === variations.sourceId), models) ||
        !variationScopeMatches(variations, live, toDomainEdges(edgesRef.current), ids)) {
      toast.error(isZh ? '畫布已變更或忙碌中，請重新預覽。' : 'Canvas changed or busy. Preview again.');
      return;
    }
    // Append after consent and publish refs before the flow reads its graph.
    const next = appendVariationGraph(nodesRef, edgesRef, toFlowNodes(variations.nodes),
      toFlowEdges(variations.edges, [...live, ...variations.nodes], models));
    setNodes(next.nodes);
    setEdges(next.edges);
    scheduleAutosave();
    void startFlowRun(ids);
  };

  const onGenerateBrollCandidates = useCallback(async (nodeId: string, request: BrollGenerationRequest) => {
    if (isFlowRunning || planLockRef.current.nodeIds.has(nodeId)) throw new Error("請等待目前生成或規劃完成。");
    const canvasId = activeProjectIdRef.current;
    return generateSequenceBroll({
      nodeId, request, models,
      readGraph: () => ({ nodes: toDomainNodes(nodesRef.current), edges: toDomainEdges(edgesRef.current) }),
      commit: (graph) => {
        const nextNodes = toFlowNodes(graph.nodes);
        const nextEdges = toFlowEdges(graph.edges, graph.nodes, models);
        // Execution reads refs immediately, before React's next render.
        nodesRef.current = nextNodes;
        edgesRef.current = nextEdges;
        setNodes(nextNodes);
        setEdges(nextEdges);
        scheduleAutosave();
      },
      runNode: async (id) => {
        if (activeProjectIdRef.current !== canvasId) throw new Error("工作區已切換，已停止提交其餘候選。");
        await onRunNode(id);
      },
      newId: () => crypto.randomUUID(),
    });
  }, [isFlowRunning, models, onRunNode, nodesRef, edgesRef, planLockRef, activeProjectIdRef, setNodes, setEdges, scheduleAutosave]);

  const onConnectInputs = useCallback((target: string, shown: CanvasEdge[]) => {
    // Recheck the entire suggestion before committing either wire; never run the model here.
    const live = toDomainNodes(nodesRef.current);
    const wires = suggestInputConnections(live, toDomainEdges(edgesRef.current), target, models);
    const locked = planLockRef.current.nodeIds;
    if (isFlowRunning || isLayoutAnimating || isSwitchingProject || locked.has(target) ||
        !wires.length || wires.length !== shown.length || wires.some((edge, i) =>
          locked.has(edge.source) || edge.source !== shown[i].source || edge.targetHandle !== shown[i].targetHandle)) {
      toast.info(isZh ? '畫布已變更或忙碌中，請重新檢查連線。' : 'Canvas changed or busy. Check the connections again.');
      return;
    }
    const next = [...edgesRef.current, ...toFlowEdges(wires, live, models)];
    edgesRef.current = next;
    setEdges(next);
    markStale([target]);
    scheduleAutosave();
    toast.success(isZh ? '已連接。請檢查輸入後再執行。' : 'Connected. Review the inputs before running.');
  }, [nodesRef, edgesRef, models, isFlowRunning, isLayoutAnimating, isSwitchingProject, isZh, setEdges, markStale, scheduleAutosave]);

  const onRevisePrompt = useCallback((target: string) => {
    // Insert an editable request into the composer instead of sending or retrying.
    const request = isZh ? '這個節點的內容未通過審核。請建議符合政策的替代提示詞，保留原本的創作目的，不要執行。'
      : 'This node was declined by content moderation. Suggest a policy-compliant alternative prompt that preserves the creative goal. Do not run it.';
    setDrawer('assistant');
    setShortcut(prev => ({ target: 'assistant', reference: `[node:${target}] ${request}`, seq: (prev?.seq ?? 0) + 1 }));
  }, [isZh]);

  const nodeContextValue = useMemo(
    () => ({
      catalog: models,
      nodes: cardInputs,
      edges: domainEdges,
      characterOptions: assets.characterOptions ?? [],
      locale,
      projectTitle: activeTitle,
      isFlowRunning,
      flowNodeIds,
      pendingWriterIds,
      waits, onResolveWait, onRunUpstream, onConnectInputs, onRevisePrompt,
      onUpdateNodeData,
      onDeleteNode,
    onCopyNode,
      onRunNode: requestRunNode,
      onFinalizeDraft: onRunNode,
      reframe: {
        canvasId: activeProjectId,
        save: () => withAgentSave(async () => undefined),
        markStale,
        refresh: () => router.refresh(),
      },
      onSwapModel,
      onReorderTargetEdges,
      onGenerateOutfit,
      onSaveCharacterBlueprint,
      onOpenLightbox: setLightbox,
      onPlanExplainer,
      onBuildScroDirector: handleBuildScroDirector,
      outdatedNodes,
      onGenerateBrollCandidates,
      onOpenTimeline: openTimeline,
      onConvertConcat: convertConcat,
      onSetDirectorClipJoin: setDirectorClipJoin,
    }),
    [
      models,
      activeProjectId, withAgentSave, router, markStale,
      cardInputs,
      domainEdges,
      assets.characterOptions,
      locale,
      activeTitle,
      isFlowRunning,
      flowNodeIds,
      pendingWriterIds,
      waits, onResolveWait, onRunUpstream, onConnectInputs, onRevisePrompt,
      onUpdateNodeData,
      onDeleteNode,
    onCopyNode,
      requestRunNode,
      onRunNode,
      setLightbox,
      onSwapModel,
      onReorderTargetEdges,
      onGenerateOutfit,
      onSaveCharacterBlueprint,
      onPlanExplainer,
      handleBuildScroDirector,
      outdatedNodes,
      onGenerateBrollCandidates,
      openTimeline,
      convertConcat,
      setDirectorClipJoin,
    ],
  );

  // Keep the workspace mounted until pending edits have reached the server.
  async function leaveCanvas(navigate: () => void) {
    if (isUploading) {
      toast.info(isZh ? "請等候上傳完成。" : "Wait for uploads to finish.");
      return;
    }
    if (saveStatus !== "saved" || saveTimerRef.current) {
      setIsSwitchingProject(true);
      try {
        await saveBeforeLeaving();
      } catch {
        toast.error(isZh ? "儲存失敗，請重試後再離開。" : "Save failed. Please retry before leaving.");
        return;
      } finally {
        setIsSwitchingProject(false);
      }
    }
    navigate();
  }

  // Keep the document, autosave, wallet and multi-wave polling hooks mounted in both views.
  if (quick) return <QuickRunPanel isZh={isZh}
    title={activeTitle} nodes={domainNodes} edges={domainEdges} models={models} outdated={outdatedNodes}
    uploading={isUploading} setUploading={setIsUploading} saveStatus={saveStatus} running={isFlowRunning}
    busy={isSwitchingProject || isLayoutAnimating || !!planLocks.nodeIds.size || !!busyIds.size || !!activeFlowRuns.length}
    onChange={onUpdateNodeData} onRun={startFlowRun} onStop={handleStopFlow}
    onFull={() => window.history.replaceState(null, '', canvasPageHref(activeProjectId, search))}
    onBack={() => void leaveCanvas(() => router.push(dashboardHref))}
  />;

  return (
    <div data-canvas-empty={nodes.length === 0} onPlayCapture={handleCanvasMediaPlay} className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#0b0e13] text-white">
      {isSwitchingProject || isCreatingProject ? <CanvasSwitchOverlay isZh={isZh} /> : null}
      <CanvasPendingInvitations isZh={isZh} />
      {navigatorOpen && <CanvasNodeNavigator index={nodeIndex} onResolveWait={onResolveWait} isZh={isZh} onClose={closeNavigator} onFocus={focusRows}
        onRetry={isLayoutAnimating || isSwitchingProject || planLocks.nodeIds.size ? undefined : requestRunNode} />}
      <CanvasTopbar
        dashboardHref={dashboardHref}
        onBackToDashboard={() => void leaveCanvas(() => {
          setIsSwitchingProject(true);
          router.push(dashboardHref);
        })}
        nodeActivity={<CanvasNodeActivity index={nodeIndex} isZh={isZh} onOpen={openNavigator} />}
        saveBeforePlaza={() => withAgentSave(async () => undefined)}
        avatarSlot={setAvatarSlot}
        locale={locale}
        projects={projects}
        folders={folders}
        activeProjectId={activeProjectId}
        activeTitle={activeTitle}
        saveStatus={saveStatus}
        flowModelCount={flowModelCount}
        isFlowRunning={isFlowRunning}
        activeFlowCount={activeFlowRuns.length}
        flowWaveProgress={flowWaveProgress}
        flowStatus={flowStatus}
        onSelectProject={(id) => void leaveCanvas(() => handleSelectProject(id))}
        onCreateProject={(folderId) => void leaveCanvas(() => handleCreateProject(folderId))}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onMoveProject={handleMoveProject}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        onRunFlow={() => setPreviewRun(true)}
        onStopFlow={handleStopFlow}
      />
      {variations && variations.canvasId === activeProjectId && <CanvasRunPreview variations
        nodes={variations.nodes} edges={variations.edges} models={models} locked={planLocks.nodeIds} isZh={isZh}
        onClose={() => setVariations(null)}
        onRun={confirmVariations}
      />}
      {upstreamPreview && upstreamPreview.canvasId === activeProjectId && <CanvasRunPreview
        upstreamIds={upstreamPreview.ids} nodes={domainNodes} edges={domainEdges} models={models}
        locked={new Set([...planLocks.nodeIds, ...flowNodeIds])} isZh={isZh}
        onClose={() => setUpstreamPreview(null)} onRun={confirmUpstream} />}
      {creditTopup && <CanvasCreditTopupDialog
        isZh={isZh}
        requiredUsd={creditTopup.requiredUsd}
        availableUsd={creditTopup.availableUsd}
        onClose={() => setCreditTopup(null)}
        onPaid={(next) => {
          syncWallet(next);
          setCreditTopup(null);
          toast.success(canvasTopupPaidHint(isZh));
        }}
      />}
      {budget.recovery && <CanvasBudgetDialog recovery={budget.recovery} wallet={creditUsd} isZh={isZh} onClose={budget.closeBudget}
        onTopup={({ requiredUsd, availableUsd }) => {
          budget.closeBudget();
          setCreditTopup({ requiredUsd, availableUsd });
        }}
        onPlan={() => {
          if (!budget.recovery) return;
          setBudgetDraft({ text: budgetPrompt(budget.recovery, creditUsd, isZh) });
          budget.closeBudget();
          setDrawer('assistant');
        }} />}
      {previewRun && !isFlowRunning && <CanvasRunPreview
        nodes={domainNodes} edges={domainEdges} models={models} locked={planLocks.nodeIds} isZh={isZh}
        onClose={() => setPreviewRun(false)}
        onRun={(ids, all) => { setPreviewRun(false); void startFlowRun(ids, all); }}
      />}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <CanvasSidebar
          locale={locale}
          models={models}
          assets={assets}
          isUploading={isUploading}
          isRefreshingModels={isRefreshingModels}
          onAddModel={(id) => addModelNodeAt(id)}
          onAddAsset={(asset) => addAssetNodeAt(asset)}
          onAddPromptNode={() => addPromptNode()}
          onAddSettingsNode={() => addSettingsNode()}
          onUploadFiles={(files) => void uploadAndPlaceFiles(files)}
          onRefreshModels={() => void handleRefreshModels()}
          creditUsd={creditUsd}
          subscribed={initialCreditLimitUsd > 0}
          onCharacterCreated={onCharacterCreated}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-row">
          <div
            ref={paneRootRef}
            className={`relative min-h-0 min-w-0 flex-1${multiSelect.moveArmed ? " scro-move-selection" : ""}`}
            onDragOver={handlePaneDragOver}
            onDragLeave={handlePaneDragLeave}
            onDrop={handlePaneDrop}
          >
            <CanvasNodeActionsContext.Provider value={nodeContextValue}>
              <PlanLockProvider ids={planLocks.nodeIds}>
              <CanvasGroupActionsContext.Provider value={groupContextValue}>
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={NODE_TYPES}
                  nodesDraggable={!isLayoutAnimating}
                  // Nodes stay selectable. A selected connection keeps its stroke and shows a delete button.
                  edgeTypes={CANVAS_EDGE_TYPES}
                  defaultEdgeOptions={CANVAS_DEFAULT_EDGE_OPTIONS}
                  onNodesChange={handleNodesChange}
                  onEdgesChange={handleEdgesChange}
                  onNodeContextMenu={(event, flowNode) => {
                    event.preventDefault();
                    setNodeMenu({ x: event.clientX, y: event.clientY, nodeId: flowNode.id });
                  }}
                  onNodeMouseEnter={(_event, node) => setHoveredNodeId(node.id)}
                  onNodeMouseLeave={(event, node) => {
                    const next = event.relatedTarget;
                    if (next instanceof Element && next.closest('[data-node-chat-toolbar]')?.getAttribute('data-node-chat-toolbar') === node.id) return;
                    setHoveredNodeId((current) => current === node.id ? null : current);
                  }}
                  onConnect={handleConnect}
                  onConnectEnd={(event, state) => {
                    const handle = state.fromHandle;
                    if (!handle?.id || state.isValid || state.toHandle || isFlowRunning || isLayoutAnimating) return;
                    if (planLockRef.current.nodeIds.has(handle.nodeId) || event.type.endsWith('cancel')) return;
                    const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
                    if (!pointer) return;
                    const x = pointer.clientX, y = pointer.clientY;
                    // Touch end retains the original event target. Hit-test the actual release.
                    const hit = document.elementFromPoint(x, y);
                    if (!hit?.classList.contains('react-flow__pane') || !paneRootRef.current?.contains(hit)) return;
                    const anchor = { nodeId: handle.nodeId, type: handle.type, id: handle.id };
                    const position = reactFlow.screenToFlowPosition({ x, y });
                    if (anchor.type === 'target') position.x -= 360;
                    const choices = smartChoices(anchor, position, domainNodes, domainEdges, models, isZh);
                    if (!choices.length) {
                      toast.info(isZh ? '此連接埠沒有可用的動作' : 'No available actions for this port');
                      return;
                    }
                    setConnectionMenu({ x, y, anchor, choices });
                  }}
                  isValidConnection={isValidConnection}
                  defaultViewport={initialProject.viewport}
                  onInit={(instance) => {
                    const saved = personalViewport.restore();
                    if (saved) { viewportRef.current = saved; void instance.setViewport(saved); }
                  }}
                  onMoveEnd={(_event, viewport) => {
                    viewportRef.current = viewport;
                    personalViewport.remember(viewport);
                  }}
                  deleteKeyCode={["Backspace", "Delete"]}
                  // Left-drag pans. Command (Mac) or Control (Windows) on the pane draws a selection box.
                  selectionOnDrag={false}
                  panOnDrag={multiSelect.moveArmed ? [1] : true}
                  // Mac trackpad: two fingers moving together pan the canvas. Pinch arrives as ctrl+wheel and zooms.
                  panOnScroll
                  panOnScrollSpeed={1}
                  zoomOnScroll={false}
                  zoomOnPinch
                  fitView={initialProject.nodes.length > 0 && initialProject.viewport.x === 0 && initialProject.viewport.y === 0}
                  className="dark"
                  proOptions={{ hideAttribution: true }}
                >
                  {flowNodes.filter(n=>n.id === hoveredNodeId && !n.hidden).map(n=><CanvasNodeShortcuts key={n.id} id={n.id} isZh={isZh} onPick={pickShortcut} onLeave={() => setHoveredNodeId(null)} />)}
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={22}
                    size={1.2}
                    color="#262e3e"
                  />
                  <Controls className="!border-white/10 !bg-[#12161f]/90" />
                  <Panel position="bottom-right" className="!m-3 flex gap-2">
                    <CanvasAutoLayoutButton
                      isZh={isZh}
                      disabled={nodes.length === 0 || isFlowRunning || planLocks.nodeIds.size > 0 || isLayoutAnimating}
                      onLayout={() => animateLayout(nodes, autoLayoutCanvas(nodes, edges, groupsApi.groups))}
                    />
                    <CanvasFitViewButton isZh={isZh} />
                  </Panel>
                  <MiniMap
                    nodeClassName={n => nodeIndex.statuses.get(n.id) === 'running' ? 'motion-safe:animate-pulse' : ''}
                    nodeColor={(n) => statusColors[nodeIndex.statuses.get(n.id) ?? 'idle'] ?? (
                      n.type === GROUP_FRAME_TYPE
                        ? "transparent"
                        : n.type === "media"
                          ? "#38bdf8"
                          : n.type === "prompt" || n.type === "character"
                            ? "#c6f24b"
                          : nodeCategoryColor(n.type, n.data as import("@/model/canvas").CanvasNodeData, models)
                    )}
                    maskColor="rgba(11, 14, 19, 0.72)"
                    className="!bottom-16 !right-3 !rounded-xl !border !border-white/10 !bg-[#12161f]/90"
                  />
                </ReactFlow>
                <CanvasCollaborators canvasId={activeProjectId} pane={paneRootRef} avatars={avatarSlot} isZh={isZh} />
                {timelineNodeId ? <SequenceTimelineDrawer initialLayout={timelineNodeId === layoutNode} canvasId={activeProjectId} planEdit={async input => { await withAgentSave(async () => undefined); return planSequenceEdit(input); }} nodeId={timelineNodeId} onClose={closeTimeline} onCopyFormat={copyFormat} /> : null}
              </CanvasGroupActionsContext.Provider>
              </PlanLockProvider>
            </CanvasNodeActionsContext.Provider>

            {nodeMenu ? (
              <CanvasNodeMenu
                generation={{ canvasId: activeProjectId, node: domainNodes.find(n => n.id === nodeMenu.nodeId), withAgentSave, acceptGraph }}
                onVariations={!isFlowRunning && !isLayoutAnimating && !planLocks.nodeIds.size &&
                  canVaryVideo(domainNodes.find(n => n.id === nodeMenu.nodeId), models) ? count => {
                    setNodeMenu(null);
                    const batch = stageVideoVariations(domainNodes, domainEdges, models, nodeMenu.nodeId, count);
                    if (batch) setVariations({ ...batch, canvasId: activeProjectId });
                  } : undefined}
                x={nodeMenu.x}
                y={nodeMenu.y}
                isZh={isZh}
                choices={contextMenuChoices({
                  frame: groupIdFromFrameId(nodeMenu.nodeId) !== null,
                  groupId:
                    groupIdFromFrameId(nodeMenu.nodeId) ??
                    groupsApi.groups.find((group) => group.memberIds.includes(nodeMenu.nodeId))?.id ??
                    null,
                })}
                onPick={(choice: ContextMenuChoice) => {
                  const ref: CanvasAgentContextRef =
                    choice.kind === "group"
                      ? { kind: "group", id: choice.groupId }
                      : { kind: "node", id: nodeMenu.nodeId };
                  setDrawer('assistant');
                  setContextRefs((prev) => addContextRef(prev, ref));
                  setNodeMenu(null);
                }}
                onClose={() => setNodeMenu(null)}
              />
            ) : null}

            {multiSelect.selectionBox ? <CanvasSelectionBox box={multiSelect.selectionBox} /> : null}
            {groupsApi.selectedIds.length >= 2 ? (
              <CanvasMultiSelectMenu
                nodes={domainNodes}
                models={models}
                selectedIds={groupsApi.selectedIds}
                onCompareAdd={addition => {
                  const wires = toFlowEdges(addition.edges, [...domainNodes, ...addition.nodes], models);
                  setNodes(prev => [...prev, ...toFlowNodes(addition.nodes)]);
                  if (wires.length) setEdges(prev => [...prev, ...wires]);
                  scheduleAutosave();
                }}
                isZh={isZh}
                count={groupsApi.selectedIds.length}
                moveArmed={multiSelect.moveArmed}
                canDelete={movableSelectionCount > 0}
                canMove={movableSelectionCount > 0}
                onDelete={deleteSelectedNodes}
                onToggleMove={multiSelect.toggleMove}
                onMoveStart={multiSelect.beginMove}
                onMoveBy={multiSelect.updateMove}
                onMoveEnd={multiSelect.endMove}
              />
            ) : null}

            <GroupSelectionBar
              isZh={isZh}
              selectedCount={groupsApi.selectedIds.length}
              canGroup={groupsApi.selectedIds.length >= 2 && !selectionIsOneGroup && !selectionHitsPlanning}
              canUngroup={selectionInGroup && !selectionHitsPlanning}
              onGroup={groupSelectedNodes}
              onUngroup={ungroupSelectedNodes}
            />

            {/* Live nodes, not the saved graph: upload placeholders are on screen but not saved. */}
            <CanvasEmptyWelcome
              nodeCount={nodes.length}
              isZh={isZh}
              onApplyTemplate={handleApplyTemplate}
              onStart={task => task === 'poster' ? addModelNodeAt('scro:poster') : handleStartTask(task)}
              onUpload={files => void uploadAndPlaceFiles(files)}
            />
            {connectionMenu && <CanvasConnectionPicker
              x={connectionMenu.x} y={connectionMenu.y} downstream={connectionMenu.anchor.type === 'source'}
              choices={connectionMenu.choices} isZh={isZh} onPick={pickConnection} onClose={closeConnectionMenu}
            />}

            <ScroGroupDialogs
              state={scroDialog}
              isZh={isZh}
              assets={assets}
              canvasMedia={canvasMedia}
              onCancel={closeScroDialog}
              onGroup={insertScroGroup}
            />

            <CanvasRightRail canvasId={activeProjectId} active={drawer} select={setDrawer} unread={unread} isZh={isZh}/>

            {/* Local file drop overlay */}
            {isDraggingFile ? (
              <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#c6f24b] bg-[#c6f24b]/10 backdrop-blur-xs">
                <div className="rounded-xl bg-[#0e121a]/95 px-5 py-3 text-sm font-bold text-[#c6f24b] shadow-xl">
                  {isZh
                    ? "放開即可上傳並建立媒體節點"
                    : "Drop file to upload & create Media node"}
                </div>
              </div>
            ) : null}
          </div>

          {showAgentGuide && drawer === 'assistant' && !nodes.length && (
            <CanvasAgentGuide isZh={isZh} dismiss={() => setShowAgentGuide(false)} />
          )}
          <CanvasAgentStatusContext.Provider value={nodeIndex.statuses}>
            <CanvasAgentDock
              nodeActivity={<CanvasNodeActivity index={nodeIndex} isZh={isZh} onOpen={openNavigator} onFocus={focusRows} />}
              key={activeProjectId}
              models={models}
              selectedIds={groupsApi.selectedIds}
              drawerTab={drawer==='assistant'||drawer==='conversation'?drawer:null}
              hidden={drawer!=='assistant'&&drawer!=='conversation'} onDrawerChange={setDrawer} onUnreadChange={setUnread}
              shortcut={shortcut}
              budgetDraft={budgetDraft}
              onConfirmExecution={async (messageId, quoteId, threadId, ids) => {
                const result = await confirmAgentExecution(messageId, quoteId, threadId);
                if (result.ok) {
                  budget.accepted(ids);
                  budget.refreshBudget();
                  setIsFlowRunning(true);
                  setFlowSettled(null);
                } else budget.handleFailure(result, ids);
                return result;
              }}
              onRunAffected={handleUpdateAffected}
              onRerunNode={requestRunNode}
              runDisabled={isFlowRunning || isLayoutAnimating || planLocks.nodeIds.size > 0}
              contextEdges={domainEdges}
              locale={locale}
              canvasId={activeProjectId}
              lockSide
              side="right"
              initialMessages={initialAgentMessages}
              initialHasMore={initialAgentHasMore}
              initialUndoId={initialProject.agentUndoId}
              onSendTurn={sendAgentTurn}
              contextRefs={contextRefs}
              contextNodes={domainNodes}
              contextGroups={groupsApi.groups}
              onRemoveContext={(ref) => setContextRefs((prev) => removeContextRef(prev, ref))}
              onContextConsumed={() => setContextRefs([])}
              onUndo={undoAgentTurn}
              onSideChange={() => {}}
            />
          </CanvasAgentStatusContext.Provider>
          {drawer==='history' && <CanvasHistoryPanel key={activeProjectId} canvasId={activeProjectId} isZh={isZh} refreshKey={historyRefreshKey} onClose={()=>{setDrawer(null);requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('button[aria-label="'+(isZh?'版本紀錄':'History')+'"]')?.focus());}} onRestore={async (version) => {
            const result = await restoreHistoryVersion(version);
            if (result.ok) {
              setActiveTitle(result.project.title);
              refreshRuns(result.project);
              applyCanvasFlowRefresh(result.project.activeFlowRun, { setIsFlowRunning, setFlowWaveProgress, setFlowSettled, setRunFailureIds });
            }
            return result;
          }} />}
          {/* Preserve drafts across drawer switches and stop pending edits while hidden. */}
          <Activity key={`workflows-${activeProjectId}`} mode={drawer==='workflows'?'visible':'hidden'}>
            <aside className="w-[min(32rem,60vw)] shrink-0 overflow-auto border-l border-white/10 bg-[#0e121a]">
              <header className="flex h-10 items-center justify-between px-3 text-sm font-bold">
                {isZh?'工作流程':'Workflows'} · SCDL
                <button type="button" aria-label={isZh?'收合':'Close'} onClick={()=>setDrawer(null)}>×</button>
              </header>
              <ScdlEditorPanel drawerOpen={drawer==='workflows'} isZh={isZh} models={models}
                graph={{nodes:domainNodes,edges:domainEdges,groups:groupsApi.groups}}
                read={readGraph} apply={applyScdl}
                busy={isUploading || isFlowRunning || isLayoutAnimating || planLocks.nodeIds.size>0 || domainNodes.some(n=>n.data.status==='running'||n.data.status==='queued')}/>
            </aside>
          </Activity>
          <aside hidden={drawer!=='export'} className="w-[min(22.5rem,60vw)] shrink-0 overflow-auto border-l border-white/10 bg-[#0e121a]">
            <header className="flex h-10 items-center justify-between border-b border-white/10 px-3 text-sm font-bold">{isZh?'匯出與匯出設定':'Export and settings'}<button type="button" aria-label={isZh?'收合':'Close'} onClick={()=>setDrawer(null)}>×</button></header>
            <div hidden={drawer!=='export'}><CanvasExportPanel graph={{nodes:domainNodes,edges:domainEdges,groups:groupsApi.groups}} title={activeTitle} isZh={isZh}/></div>
          </aside>
        </div>
      </div>

      <CanvasLightbox
        item={lightbox}
        projectId={activeProjectId}
        onUploadFiles={uploadAndPlaceFiles}
        onExportBrand={(build) => {
          const additions = build(getCenterPosition());
          setNodes((prev) => [...prev, ...additions]);
          scheduleAutosave();
        }}
        projectTitle={activeTitle}
        onClose={() => setLightbox(null)}
      />
      {replanRun ? (
        <ReplanBeforeRunDialog
          isZh={isZh}
          nodeLabel={replanRun.nodeLabel}
          affected={replanRun.affected}
          onCancel={cancelReplanRun}
          onConfirm={confirmReplanRun}
        />
      ) : null}
    </div>
  );
}
