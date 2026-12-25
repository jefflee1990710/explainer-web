'use client';

import { useCallback, useRef } from 'react';
import { toast } from 'sonner';
import type { CanvasNodeData } from '@/model/canvas';
import { planExplainerVideoAction } from '@/presentation/actions/canvas-explainer-video';
import { EXPLAINER_VIDEO_ID } from '../motion/motion-options';
import { toFlowEdges, toFlowNodes } from './canvas-graph-state';
import type { CanvasDirectorsHookDeps } from './use-canvas-directors';

// Only send the visible brief, never other graph data, assets or job metadata.
function brief(data: CanvasNodeData) {
  const p = data.toolParams ?? {};
  return {
    topic: data.prompt?.trim(), style: p.style ?? 'motion', duration: p.duration ?? 30,
    aspectRatio: p.aspectRatio ?? '9:16', language: p.language ?? 'en', voice: p.voice ?? 'bella',
    speed: p.speed ?? 1.2, captions: p.captions ?? 'active-word',
  };
}

export function useExplainerVideo({ nodesRef, activeProjectIdRef, models, isZh, setNodes, setEdges,
  addGroup, scheduleAutosave }: CanvasDirectorsHookDeps) {
  const pending = useRef(new Set<string>());
  return useCallback(async (id: string) => {
    const project = activeProjectIdRef.current;
    const key = `${project}:${id}`;
    const card = () => nodesRef.current.find(n => n.id === id && n.data.modelId === EXPLAINER_VIDEO_ID);
    const node = card();
    if (!node || pending.current.has(key)) return;
    const input = brief(node.data);
    const failure = isZh ? '分鏡規劃失敗，請重試。' : 'Could not plan the scenes. Please try again.';
    pending.current.add(key);
    try {
      const draft = await planExplainerVideoAction(project, input);
      const current = card();
      if (!current || activeProjectIdRef.current !== project) return;
      if (draft.error) {
        const messages = {
          settings: isZh ? '請輸入 1–2,000 字的主題並檢查設定。' : 'Enter a topic of 1–2,000 characters and check the settings.',
          access: isZh ? '無法存取畫布。' : 'Canvas access denied.',
          limit: isZh ? '規劃次數已達上限，請稍後再試。' : 'Planning limit reached. Try again in a minute.',
          planning: failure,
        };
        toast.error(messages[draft.error]);
        return;
      }
      if (JSON.stringify(input) !== JSON.stringify(brief(current.data))) {
        toast.info(isZh ? '設定已變更，請重新規劃。' : 'The brief changed. Build again with the new settings.');
        return;
      }
      // Append rather than replace previous edits. Place each new group beyond occupied cards.
      const left = nodesRef.current.reduce((x, n) => Math.max(x, n.position.x + (n.measured?.width ?? 400) + 120), current.position.x + 440);
      const rows = toFlowNodes(draft.nodes).map(n => ({ ...n, position: {
        x: left + n.position.x, y: current.position.y + n.position.y,
      } }));
      const wires = toFlowEdges(draft.edges, draft.nodes, models);
      setNodes(prev => [...prev, ...rows]);
      setEdges(prev => [...prev, ...wires]);
      addGroup({ id: draft.prefix, kind: 'custom', color: 'lime', memberIds: rows.map(n => n.id),
        title: `${isZh ? '解說影片' : 'Explainer Video'} · ${input.topic?.slice(0, 60)}` });
      scheduleAutosave();
      toast.success(isZh ? '工作流程已加入右側。請先檢查分鏡再執行群組。' : 'Workflow added on the right. Review the scenes before running the group.');
    } catch {
      if (activeProjectIdRef.current === project) toast.error(failure);
    } finally {
      pending.current.delete(key);
    }
  }, [nodesRef, activeProjectIdRef, models, isZh, setNodes, setEdges, addGroup, scheduleAutosave]);
}
