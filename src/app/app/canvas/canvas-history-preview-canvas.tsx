'use client';

import { useMemo, useState, type ComponentType } from 'react';
import { ReactFlow, ReactFlowProvider, Background, BackgroundVariant, NodeChangeset } from '@xyflow/react';
import type { CanvasNode, CanvasEdge, CanvasGroup } from '@/model/canvas';
import type { CanvasRevisionView } from '@/model/canvas-history';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { CANVAS_NODE_TYPES } from './canvas-node-types';
import { CanvasNodeActionsContext } from './nodes/port-colors';
import { CanvasGroupActionsContext } from './groups/group-actions-context';
import { buildGroupFrames } from './groups/group-frames';
import { toFlowNodes, toFlowEdges, type FlowNode } from './workspace/canvas-graph-state';
import '@xyflow/react/dist/style.css';

const noop = () => {};

function readOnlyCard<P extends { id: string }>(Card: ComponentType<P>): ComponentType<P> {
  return function HistoryCard(props: P) {
    return <div inert style={{ width: '100%', height: '100%' }}><Card {...props} /></div>;
  };
}
const HISTORY_NODE_TYPES = {
  prompt: readOnlyCard(CANVAS_NODE_TYPES.prompt),
  media: readOnlyCard(CANVAS_NODE_TYPES.media),
  character: readOnlyCard(CANVAS_NODE_TYPES.character),
  model: readOnlyCard(CANVAS_NODE_TYPES.model),
  settings: readOnlyCard(CANVAS_NODE_TYPES.settings),
  groupFrame: readOnlyCard(CANVAS_NODE_TYPES.groupFrame),
};

export function CanvasHistoryPreviewCanvas({ view, emptyLabel, locale = 'en' }: { view: CanvasRevisionView; emptyLabel: string; locale?: string }) {
  const nodes = useMemo<CanvasNode[]>(() => view.nodes.map((node) => ({
    id: node.id, type: node.type as CanvasNode['type'], position: { x: node.x, y: node.y },
    data: node.data ?? { label: node.label, text: node.detail },
  })), [view]);
  const edges = useMemo<CanvasEdge[]>(() => view.edges.map((edge) => ({
    ...edge, sourceHandle: edge.sourceHandle ?? 'output', targetHandle: edge.targetHandle ?? 'prompt',
  })), [view]);
  const [flowNodes, setFlowNodes] = useState<FlowNode[]>(() => toFlowNodes(nodes));
  const groups = useMemo<CanvasGroup[]>(() => view.groups.map((group) => ({
    id: group.id, title: group.title, color: group.color as CanvasGroup['color'], kind: group.kind ?? 'custom', collapsed: group.collapsed, memberIds: group.nodeIds,
  })), [view]);
  const displayNodes = useMemo(() => {
    const hiddenIds = new Set(groups.filter(group => group.collapsed).flatMap(group => group.memberIds));
    return [...buildGroupFrames(groups, flowNodes), ...flowNodes.map(node => hiddenIds.has(node.id) ? { ...node, hidden: true } : node)];
  }, [groups, flowNodes]);
  const flowEdges = useMemo(() => toFlowEdges(edges, nodes, STATIC_CANVAS_MODELS), [edges, nodes]);
  const context = useMemo(() => ({
    readOnly: true, catalog: STATIC_CANVAS_MODELS, nodes, edges, characterOptions: [], locale, projectTitle: view.title,
    isFlowRunning: false, outdatedNodes: new Map(),
    onUpdateNodeData: noop, onDeleteNode: noop, onCopyNode: noop, onRunNode: noop, onSwapModel: noop,
    onReorderTargetEdges: noop, onOpenLightbox: noop, onPlanExplainer: noop, onBuildScroDirector: noop,
  }), [nodes, edges, locale, view.title]);
  if (!nodes.length) return <p className="grid h-full place-items-center text-sm text-white/55">{emptyLabel}</p>;
  return <div data-testid="history-graph-preview" aria-label={`Version ${view.version}`} className="h-full w-full">
    <CanvasNodeActionsContext.Provider value={context}>
      <CanvasGroupActionsContext.Provider value={{ isZh: locale.startsWith('zh'), isFlowRunning: false, onRename: noop, onColor: noop, onToggleCollapse: noop, onRun: noop, onUngroup: noop, onDelete: noop }}>
        <ReactFlowProvider>
        <ReactFlow
          nodes={displayNodes} edges={flowEdges} nodeTypes={HISTORY_NODE_TYPES}
          onNodesChange={(changes) => {
            const dimensions = changes.getByType('dimensions');
            if (dimensions.length) setFlowNodes((current) => new NodeChangeset<FlowNode>(dimensions).applyTo(current));
          }}
          nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
          nodesFocusable={false} edgesFocusable={false} edgesReconnectable={false} deleteKeyCode={null}
          fitView fitViewOptions={{ padding: 0.2 }} minZoom={0.15} maxZoom={2}
          proOptions={{ hideAttribution: true }}
          className="[&_.react-flow__node]:pointer-events-none"
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#1e2535" />
        </ReactFlow>
        </ReactFlowProvider>
      </CanvasGroupActionsContext.Provider>
    </CanvasNodeActionsContext.Provider>
  </div>;
}
