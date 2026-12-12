"use client";

import { useNodeId } from "@xyflow/react";
import { Copy } from "lucide-react";
import { useCanvasNodeActions } from "./port-colors";

// React Flow supplies the owning node ID for every card variant.
export function CopyNodeButton() {
  const id = useNodeId();
  const { locale, onCopyNode, nodes } = useCanvasNodeActions();
  const node = nodes.find((item) => item.id === id);
  const label = locale.startsWith("zh") ? "複製節點" : "Copy node";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={!id || Boolean(node?.data.mediaUpload)}
      onClick={(event) => { event.stopPropagation(); if (id) onCopyNode(id); }}
      className="nodrag nopan cursor-pointer rounded-md p-1 text-white/40 transition hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
