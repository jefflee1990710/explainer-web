// Browser-only fixture. The runner supplies all network-facing operations.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import { CanvasNodeActionsContext } from '@/app/app/canvas/nodes/port-colors';
import { CanvasAgentDock } from '@/app/app/canvas/agent/canvas-agent-dock';
import { ExplainerDirectorCard } from '@/app/app/canvas/nodes/explainer-director-card';
import { useCanvasDirectors } from '@/app/app/canvas/workspace/use-canvas-directors';
import { I18nProvider } from '@/presentation/components/i18n-provider';

const noop = () => {};
const empty = [];
const initial = [{ id: 'director', type: 'model', position: { x: 0, y: 0 }, data: {
  modelId: 'scro:explainer', prompt: 'Fixture topic', toolParams: { plannerMode: true },
} }];

function Director() {
  const [nodes, setNodes] = useState(() => JSON.parse(sessionStorage.getItem('nodes')) ?? initial);
  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
    sessionStorage.setItem('nodes', JSON.stringify(nodes));
  }, [nodes]);
  const { onPlanExplainer } = useCanvasDirectors({
    nodes, nodesRef, setNodes, models: empty, setEdges: noop, scheduleAutosave: noop,
    activeProjectIdRef: useRef('fixture'), edgesRef: useRef(empty), jobOutputRef: useRef(new Map()),
    runAfterReplanRef: useRef(new Map()), viewportRef: useRef({ x: 0, y: 0, zoom: 1 }),
    addGroup: noop, applyPendingGroupLayout: noop,
  });
  return <ReactFlowProvider><CanvasNodeActionsContext.Provider value={{}}><ExplainerDirectorCard data={nodes[0].data} characterOptions={empty}
    incomingHandles={empty} onRemove={noop} onUpdate={noop} onPlan={() => onPlanExplainer('director')} />
  </CanvasNodeActionsContext.Provider></ReactFlowProvider>;
}

function App() {
  return <I18nProvider initialLocale="en"><Director /><CanvasAgentDock locale="en" canvasId="fixture"
    side="bottom" initialMessages={empty} contextRefs={empty} contextNodes={empty} contextGroups={empty}
    onContextConsumed={noop} onRemoveContext={noop} onSideChange={noop} onSendTurn={window.fixture.send} />
  </I18nProvider>;
}
createRoot(document.querySelector('#root')).render(<App />);
