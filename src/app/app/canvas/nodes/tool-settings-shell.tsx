"use client";

// Frame for the Setting card: header, body, note, and the output handle.

import { useState, type ReactNode } from "react";
import { Handle, Position } from "@xyflow/react";
import { CopyNodeButton } from "./copy-node-button";
import { SlidersHorizontal, Pencil, Check, X } from "lucide-react";

export function ToolSettingsShell({
  nodeId,
  nodeData,
  onUpdateNodeData,
  isZh,
  title,
  color,
  selected,
  children,
}: {
  nodeId?: string;
  nodeData?: { label?: string };
  onUpdateNodeData?: (id: string, patch: { label?: string }) => void;
  isZh: boolean;
  title: string;
  color: string;
  selected: boolean;
  children: ReactNode;
}) {
  const [renaming, setRenaming] = useState(false);
  const [nameInput, setNameInput] = useState(nodeData?.label || "");
  const displayName = nodeData?.label || title;

  return (
    <div
      className={`group relative w-[280px] rounded-[16px] border bg-[#12161f]/95 shadow-[0_14px_34px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all ${
        selected ? "border-[#c6f24b] ring-2 ring-[#c6f24b]/25" : "border-[#252c3b] hover:border-[#374157]"
      }`}
    >
      <div className="flex items-center gap-1.5 border-b border-white/6 px-3 py-2">
        <span
          className="grid h-5 w-5 shrink-0 place-items-center rounded-md"
          style={{ backgroundColor: `${color}22`, color }}
        >
          <SlidersHorizontal className="h-3 w-3" />
        </span>
        {renaming && nodeId && onUpdateNodeData ? (
          <div className="nodrag flex flex-1 items-center gap-1">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value.slice(0, 40))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onUpdateNodeData(nodeId, { label: nameInput.trim() || undefined });
                  setRenaming(false);
                } else if (e.key === "Escape") {
                  setNameInput(nodeData?.label || "");
                  setRenaming(false);
                }
              }}
              autoFocus
              className="min-w-0 flex-1 rounded bg-white/10 px-1.5 py-0.5 text-[11.5px] font-semibold text-white/90 outline-none focus:bg-white/15"
            />
            <button
              type="button"
              onClick={() => {
                onUpdateNodeData(nodeId, { label: nameInput.trim() || undefined });
                setRenaming(false);
              }}
              className="cursor-pointer rounded p-0.5 text-emerald-400 hover:bg-white/10"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setNameInput(nodeData?.label || "");
                setRenaming(false);
              }}
              className="cursor-pointer rounded p-0.5 text-white/60 hover:bg-white/10"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <>
            <span className="flex-1 truncate text-[11.5px] font-semibold text-white/90">{displayName}</span>
            {nodeId && onUpdateNodeData ? (
              <button
                type="button"
                onClick={() => {
                  setNameInput(nodeData?.label || "");
                  setRenaming(true);
                }}
                title={isZh ? "重新命名" : "Rename"}
                className="nodrag cursor-pointer rounded p-0.5 text-white/40 opacity-0 transition hover:bg-white/8 hover:text-white group-hover:opacity-100"
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
            ) : null}
          </>
        )}
        <div className={nodeId && onUpdateNodeData ? "" : "ml-auto"}>
          <CopyNodeButton />
        </div>
      </div>
      {/* min-w-0 lets variable rows shrink inside the fixed card width. */}
      <div className="flex min-w-0 flex-col gap-2.5 p-3">
        {children}
        <p className="text-[10.5px] leading-relaxed text-white/45">
          {isZh
            ? "改動在已連接的節點執行時生效，已生成的預覽會標示為舊版本。"
            : "Changes apply when the wired nodes run; existing previews show as old versions."}
        </p>
      </div>
      <Handle
        type="source"
        id="output"
        position={Position.Right}
        style={{ width: 12, height: 12, backgroundColor: color, border: "2px solid #0b0e13" }}
      />
    </div>
  );
}
