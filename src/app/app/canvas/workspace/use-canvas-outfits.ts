"use client";

// Character outfit generation from the wired outfit pieces, and the poll that paints the new look onto the node.

import { useCallback, useEffect, useMemo, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Edge } from "@xyflow/react";
import { toast } from "sonner";
import type { CanvasNodeData } from "@/model/canvas";
import { formatCanvasJobError } from '../format-canvas-job-error';
import { generateCanvasCharacterOutfitAction, refreshCanvasOutfitAction } from '@/presentation/actions/canvas';
import { characterOutfitEditInstruction, outfitWiresFromGraph } from "@/service/canvas/core/character-node";
import { JOB_POLL_INTERVAL_MS } from "@/app/app/canvas/workspace/canvas-timing";
import { toDomainEdges, toDomainNodes, type FlowNode } from "@/app/app/canvas/workspace/canvas-graph-state";

export type CanvasOutfitsHookDeps = {
  nodes: FlowNode[];
  isZh: boolean;
  setNodes: Dispatch<SetStateAction<FlowNode[]>>;
  scheduleAutosave: () => void;
  nodesRef: MutableRefObject<FlowNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
};

export function useCanvasOutfits({ nodes, isZh, setNodes, scheduleAutosave, nodesRef, edgesRef }: CanvasOutfitsHookDeps) {
  const onGenerateOutfit = useCallback(
    async (nodeId: string) => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      const characterId = node?.data.characterId;
      if (!node || node.type !== "character" || !characterId) {
        toast.error(isZh ? "這個角色節點缺少角色資料" : "This character node is missing its character");
        return;
      }
      const wires = outfitWiresFromGraph(
        nodeId,
        toDomainNodes(nodesRef.current),
        toDomainEdges(edgesRef.current),
      );
      if (wires.some(wire => !wire.url)) {
        toast.error(isZh ? "穿搭圖片尚未就緒，請先完成上游圖片" : "Finish the connected outfit images first");
        return;
      }
      const instruction = characterOutfitEditInstruction(wires);
      if (!instruction) {
        toast.error(isZh ? "先把穿搭接到角色節點" : "Connect an outfit to the character first");
        return;
      }
      setNodes((prev) =>
        prev.map((item) =>
          item.id === nodeId
            ? { ...item, data: { ...item.data, status: "queued", lastError: undefined } }
            : item,
        ),
      );
      const updateDefaultOutfit = node.data.toolParams?.updateDefaultOutfit === true;
      const result = await generateCanvasCharacterOutfitAction({
        characterId,
        instruction,
        outfitImages: wires.flatMap(({ handle, url }) => url ? [{ handle, url }] : []),
        updateDefaultOutfit,
      }).catch(() => ({ ok: false as const, error: 'SUBMISSION_UNKNOWN' }));
      if (!result.ok) {
        setNodes((prev) =>
          prev.map((item) =>
            item.id === nodeId
              ? { ...item, data: { ...item.data, status: "failed", lastError: result.error } }
              : item,
          ),
        );
        toast.error(formatCanvasJobError(undefined, result.error, isZh));
        return;
      }
      setNodes((prev) =>
        prev.map((item) =>
          item.id === nodeId
            ? {
                ...item,
                data: {
                  ...item.data,
                  status: "running",
                  lastCostUsd: result.chargedUsd,
                  toolParams: {
                    ...(item.data.toolParams ?? {}),
                    versionId: result.versionId,
                  },
                },
              }
            : item,
        ),
      );
      scheduleAutosave();
      toast.success(isZh ? "已開始生成新造型" : "Outfit generation started");
    },
    [isZh, scheduleAutosave, setNodes, nodesRef, edgesRef],
  );

  const outfitWatchKey = useMemo(
    () =>
      nodes
        .filter(
          (node) =>
            node.type === "character" &&
            node.data.status === "running" && node.data.toolParams?.versionId,
        )
        // Restart polling for a new version; a queued node still has the previous ID.
        .map((node) => `${node.id}:${node.data.toolParams?.versionId}`)
        .join(","),
    [nodes],
  );

  // Follow the character blueprint job and paint the new outfit onto the node.
  useEffect(() => {
    if (!outfitWatchKey) return;
    let alive = true;
    let inFlight = false;

    const tick = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
      const pending = nodesRef.current.filter(
        (node) =>
          node.type === "character" &&
          node.data.status === "running" &&
          node.data.characterId &&
          typeof node.data.toolParams?.versionId === "string",
      );
      const byCharacter = new Map<string, FlowNode[]>();
      for (const node of pending) {
        const characterId = node.data.characterId ?? "";
        const list = byCharacter.get(characterId) ?? [];
        list.push(node);
        byCharacter.set(characterId, list);
      }

      for (const [characterId, group] of byCharacter) {
        const versions = await refreshCanvasOutfitAction(characterId).catch(() => []);
        if (!alive || !versions.length) continue;
        const updates = new Map<string, Partial<CanvasNodeData>>();
        for (const node of group) {
          const versionId = String(node.data.toolParams?.versionId ?? "");
          const version = versions.find((item) => item.id === versionId);
          if (!version) continue;
          if (version.status === "failed") {
            updates.set(node.id, {
              status: "failed",
              lastError: version.error,
            });
            continue;
          }
          // The standing view shows the entire outfit, unlike the composite or portrait.
          const url = version.profileUrl || version.blueprintUrl || version.portraitUrl;
          if (version.status !== "completed" || !url) {
            updates.set(node.id, { status: "running" });
            continue;
          }
          updates.set(node.id, {
            status: "completed",
            outputUrl: url,
            outputKind: "image",
            lastError: undefined,
          });
        }
        if (updates.size === 0) continue;
        setNodes((prev) =>
          prev.map((node) => {
            const patch = updates.get(node.id);
            if (!patch || node.data.status !== "running" || node.data.toolParams?.versionId !==
              group.find(item => item.id === node.id)?.data.toolParams?.versionId) return node;
            return { ...node, data: { ...node.data, ...patch } };
          }),
        );
        scheduleAutosave();
      }
      } finally {
        inFlight = false;
      }
    };

    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, JOB_POLL_INTERVAL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [outfitWatchKey, isZh, scheduleAutosave, setNodes, nodesRef]);

  return { onGenerateOutfit };
}
