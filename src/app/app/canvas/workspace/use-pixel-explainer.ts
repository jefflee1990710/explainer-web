'use client';

import { useMemo, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { Edge } from '@xyflow/react';
import type { CanvasGroup, CanvasNodeData } from '@/model/canvas';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import type { CanvasFlowRunDto } from '@/model/canvas-dto';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { planPixelExplainerAction, readPixelNarrationAction, suggestPixelTopicsAction } from '@/presentation/actions/canvas-pixel-explainer';
import { withGroup } from '@/service/canvas/core/groups';
import { approves, childId, pixelStep, type PixelApproval } from '@/service/canvas/core/pixel-explainer/graph';
import { pixelBrief, readPixelDraft, readPixelSettings, type PixelDraft, type PixelIdea } from '@/service/canvas/core/pixel-explainer/plan';
import { PIXEL_EXPLAINER_ID } from '@/service/canvas/directors/explainer-planner';
import { groupRunState } from '../groups/group-run-state';
import { toFlowEdges, toFlowNodes, type FlowNode } from './canvas-graph-state';

// Actions resolve to a message for the card to show; the editor has no toast host.
export type PixelExplainerActions = {
  plan: (id: string) => Promise<string | undefined>;
  suggest: (id: string) => Promise<PixelIdea[] | string | undefined>;
  run: (id: string, approval: PixelApproval) => Promise<string | undefined>;
  measure: (id: string) => Promise<string | undefined>;
  // Undefined when the children have no group.
  groupOpen: (id: string) => boolean | undefined;
  toggleGroup: (id: string) => void;
};

type Deps = {
  nodesRef: RefObject<FlowNode[]>; edgesRef: RefObject<Edge[]>; activeProjectIdRef: RefObject<string>;
  setNodes: Dispatch<SetStateAction<FlowNode[]>>; setEdges: Dispatch<SetStateAction<Edge[]>>;
  models: readonly CanvasModelSpec[]; locale: string; isZh: boolean;
  readGraph: () => CanvasAgentGraph;
  withAgentSave: <T>(task: (base: CanvasAgentGraph) => Promise<T>) => Promise<T>;
  onUpdateNodeData: (id: string, patch: Partial<CanvasNodeData>) => void;
  scheduleAutosave: () => void;
  groups: readonly CanvasGroup[]; resetGroups: (groups: CanvasGroup[]) => void; toggleCollapse: (id: string) => void;
  runs: readonly CanvasFlowRunDto[]; busyIds: ReadonlySet<string>;
  startFlowRun: (ids: string[]) => Promise<void>;
};

export function usePixelExplainer({ nodesRef, edgesRef, activeProjectIdRef, setNodes, setEdges, models, locale, isZh, readGraph,
  withAgentSave, onUpdateNodeData, scheduleAutosave, groups: liveGroups, resetGroups, toggleCollapse, runs, busyIds, startFlowRun }: Deps): PixelExplainerActions {
  const pending = useRef(new Set<string>());
  return useMemo(() => {
    const t = (en: string, zh: string) => isZh ? zh : en;
    const card = (id: string) => nodesRef.current.find(n => n.id === id && n.data.modelId === PIXEL_EXPLAINER_ID);
    const prefixOf = (id: string) => { const node = card(id); return node && readPixelDraft(id, node.data)?.build?.prefix; };

    // One action per card at a time; results for a canvas the user left are dropped.
    async function once<T>(id: string, failure: string, task: (project: string, alive: () => FlowNode | undefined) => Promise<T>) {
      const project = activeProjectIdRef.current, key = `${project}:${id}`;
      if (pending.current.has(key)) return;
      pending.current.add(key);
      const alive = () => activeProjectIdRef.current === project ? card(id) : undefined;
      try { return await task(project, alive); }
      catch { if (alive()) return failure; }
      finally { pending.current.delete(key); }
    }
    const planFailure = t('Could not plan the storyboard. Please try again.', '分鏡規劃失敗，請重試。');
    const report = (result: { error: string; reason?: string }) => {
      const messages: Record<string, string> = {
        settings: t('Enter a topic of up to 3,000 characters.', '請輸入 3,000 字以內的主題。'),
        access: t('Canvas access denied.', '無法存取畫布。'),
        limit: t('Planning limit reached (4 per minute, 30 per day). Try again later.', '規劃次數已達上限（每分鐘 4 次、每日 30 次），請稍後再試。'),
        refused: result.reason ?? planFailure,
      };
      return messages[result.error] ?? planFailure;
    };

    return {
      plan: (id) => once(id, planFailure, async (project, alive) => {
        const node = alive();
        if (!node) return;
        const brief = pixelBrief(readPixelSettings(node.data, locale));
        const result = await planPixelExplainerAction(project, brief);
        const current = alive();
        if (!current) return;
        if ('error' in result) return report(result);
        if (JSON.stringify(brief) !== JSON.stringify(pixelBrief(readPixelSettings(current.data, locale)))) {
          return t('The brief changed. Plan again with the new settings.', '設定已變更，請重新規劃。');
        }
        // A new plan starts a new build; earlier children stay on the canvas.
        const pixel: PixelDraft = { brief, plan: result.plan };
        onUpdateNodeData(id, { toolParams: { ...current.data.toolParams, language: brief.language, pixel } });
      }),

      suggest: (id) => once(id, planFailure, async (project, alive) => {
        const node = alive();
        if (!node) return;
        const { topic, language } = readPixelSettings(node.data, locale);
        const result = await suggestPixelTopicsAction(project, topic, language);
        if (!alive()) return;
        if ('error' in result) return report(result);
        return result.ideas;
      }),

      run: (id, approval) => once(id, t('Could not save the canvas. Please try again.', '無法儲存畫布，請重試。'), async (_, alive) => {
        const graph = readGraph();
        const node = graph.nodes.find(n => n.id === id);
        const draft = node && readPixelDraft(id, node.data);
        if (!node || !draft) return;
        const build = draft.build ?? { owner: id, prefix: `px-${crypto.randomUUID().slice(0, 12)}`, sigs: {}, video: false,
          // Place a new group beyond occupied cards.
          origin: { x: Math.round(nodesRef.current.reduce((x, n) => Math.max(x, n.position.x + (n.measured?.width ?? 400) + 120), node.position.x + 480)), y: node.position.y } };
        const step = pixelStep(graph, draft, readPixelSettings(node.data, locale), build, models, isZh, approval.rerun);
        const changed = t('The canvas changed or is busy. Check the price and try again.', '畫布已變更或忙碌中，請確認價格後再試。');
        if (!step || step.blocked || step.busy || step.quote.unavailable || !step.quote.ids.length || !approves(approval, step) ||
            groupRunState(step.sync.children, runs, busyIds).blocked) return changed;

        const { sync } = step;
        const live = new Map(nodesRef.current.map(n => [n.id, n]));
        const before = new Map(graph.nodes.map(n => [n.id, n.data]));
        const pixel: PixelDraft = { ...draft, build: sync.build };
        const next = sync.nodes.map(n => {
          const old = live.get(n.id);
          if (!old) return toFlowNodes([n])[0]!;
          if (n.id === id) return { ...old, data: { ...old.data, toolParams: { ...old.data.toolParams, pixel } } };
          return before.get(n.id) === n.data ? old : { ...old, data: n.data };
        });
        const kept = new Set(sync.nodes.map(n => n.id));
        next.push(...nodesRef.current.filter(n => !before.has(n.id) && !kept.has(n.id)));
        const wires = toFlowEdges(sync.edges, sync.nodes, models);
        const group = graph.groups?.find(g => g.id === build.prefix);
        const groups = group ? graph.groups!.map(g => g === group ? { ...g, memberIds: [...new Set([...g.memberIds, ...sync.children])] } : g)
          : draft.build ? graph.groups ?? [] : withGroup(graph.groups ?? [], { id: build.prefix, kind: 'custom', color: 'violet', collapsed: true,
            memberIds: sync.children, title: `8-bit · ${draft.plan.title}`.slice(0, 120) });
        // Publish refs before saving so the group and children persist together.
        nodesRef.current = next; setNodes(next);
        edgesRef.current = wires; setEdges(wires);
        resetGroups(groups);
        scheduleAutosave();
        await withAgentSave(async () => undefined);
        if (!alive()) return;
        // Recheck after saving: another tab may have changed these children.
        const saved = readGraph();
        const savedCard = saved.nodes.find(n => n.id === id)!;
        const savedDraft = readPixelDraft(id, savedCard.data);
        const again = savedDraft?.build && pixelStep(saved, savedDraft, readPixelSettings(savedCard.data, locale), savedDraft.build, models, isZh, approval.rerun);
        if (!again || again.busy || again.blocked || !approves(approval, again)) return changed;
        await startFlowRun(again.quote.ids);
      }),

      measure: (id) => once(id, t('Could not read the narration length.', '無法讀取旁白長度。'), async (project, alive) => {
        const prefix = prefixOf(id);
        if (!prefix) return;
        const metas = await readPixelNarrationAction(project, [1, 2, 3, 4].map(n => childId(prefix, `s${n}-voice`)));
        if (!alive()) return;
        setNodes(prev => prev.map(n => metas[n.id] && metas[n.id]!.url === n.data.outputUrl ? { ...n, data: { ...n.data, outputMeta: metas[n.id] } } : n));
        return undefined;
      }),

      groupOpen: (id) => {
        const prefix = prefixOf(id), group = prefix && liveGroups.find(g => g.id === prefix);
        return group ? !group.collapsed : undefined;
      },
      toggleGroup: (id) => { const prefix = prefixOf(id); if (prefix) toggleCollapse(prefix); },
    };
  }, [nodesRef, edgesRef, activeProjectIdRef, setNodes, setEdges, models, locale, isZh, readGraph,
    withAgentSave, onUpdateNodeData, scheduleAutosave, liveGroups, resetGroups, toggleCollapse, runs, busyIds, startFlowRun]);
}
