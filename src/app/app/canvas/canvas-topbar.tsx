"use client";

// Canvas header: project switcher, collaboration controls, and Run Flow.

import { useCallback, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Loader2,
  Play,
  Square,
} from "lucide-react";
import { CanvasNotificationButton } from "./canvas-notification-button";
import { CanvasHeaderFlowStatus } from "@/app/app/canvas/canvas-header-flow-status";
import { CanvasShareDialog } from "./canvas-share-dialog";
import { CanvasHeaderTitle } from "@/app/app/canvas/canvas-header-title";
import { CanvasLibraryDialog } from "@/app/app/canvas/canvas-library-dialog";
import { ComposedInput } from "@/app/app/canvas/nodes/composed-text-field";
import type { CanvasFolderDto } from "@/model/canvas-dto";
import type { CanvasProjectSummaryDto } from "@/model/canvas-dto";
import type { CanvasFlowHeaderStatus } from "@/app/app/canvas/flow-header-status";

export type SaveStatus = "saved" | "saving" | "dirty" | "error";

export function CanvasTopbar({
  locale,
  projects,
  folders,
  activeProjectId,
  activeTitle,
  saveStatus,
  flowModelCount,
  isFlowRunning,
  activeFlowCount = 0,
  flowWaveProgress,
  flowStatus,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onMoveProject,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onRunFlow,
  onStopFlow,
  avatarSlot,
  nodeActivity,
  saveBeforePlaza,
  dashboardHref,
  onBackToDashboard,
}: {
  dashboardHref: string;
  onBackToDashboard: () => void;
  nodeActivity?: React.ReactNode;
  saveBeforePlaza: () => Promise<void>;
  avatarSlot?: (el: HTMLDivElement | null) => void;
  locale: string;
  projects: readonly CanvasProjectSummaryDto[];
  folders: readonly CanvasFolderDto[];
  activeProjectId: string;
  activeTitle: string;
  saveStatus: SaveStatus;
  flowModelCount: number;
  isFlowRunning: boolean;
  activeFlowCount?: number;
  flowWaveProgress: { current: number; total: number } | null;
  flowStatus: CanvasFlowHeaderStatus | null;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (folderId?: string) => void;
  onRenameProject: (projectId: string, nextTitle: string) => void;
  onDeleteProject: (projectId: string) => void;
  onMoveProject: (projectId: string, folderId: string | null) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onRunFlow: () => void;
  onStopFlow: () => void;
}) {
  const isZh = locale === "zh-Hant" || locale === "zh-Hans";
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  // Save status updates must not restart the share dialog's focus effect.
  const closeSharing = useCallback(() => setSharingOpen(false), []);
  const titleRef = useRef(activeTitle);
  const skipTitleCommit = useRef(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitleState] = useState(activeTitle);
  const setDraftTitle = (next: string) => {
    titleRef.current = next;
    setDraftTitleState(next);
  };

  function startRename() {
    setDraftTitle(activeTitle);
    setEditingTitle(true);
  }

  function commitRename(raw = titleRef.current) {
    const trimmed = raw.trim();
    setEditingTitle(false);
    if (trimmed && trimmed !== activeTitle) {
      onRenameProject(activeProjectId, trimmed);
    }
  }

  const saveLabel =
    saveStatus === "saving"
      ? isZh
        ? "儲存中…"
        : "Saving…"
      : saveStatus === "dirty"
        ? isZh
          ? "未儲存"
          : "Unsaved"
        : saveStatus === "error"
          ? isZh
            ? "儲存失敗"
            : "Save failed"
          : isZh
            ? "已自動儲存"
            : "Saved";

  return (
    <>
    <header className="relative z-30 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-white/8 bg-[#0e121a]/95 px-3 backdrop-blur-md">
      {/* Centered live flow status. Sits above the side controls without a second bar. */}
      {(!nodeActivity || flowStatus?.scope === 'flow') && <CanvasHeaderFlowStatus status={flowStatus} isZh={isZh} />}
      {/* Left: project switcher, inline rename, save pill */}
      <div className="flex min-w-0 items-center gap-2">
        <a
          href={dashboardHref}
          data-save-before-navigation
          aria-label={isZh ? "返回畫布總覽" : "Back to canvas dashboard"}
          title={isZh ? "返回畫布總覽" : "Back to canvas dashboard"}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-[#c6f24b]"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onBackToDashboard();
          }}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </a>
        {editingTitle ? (
          <div className="flex items-center gap-1">
            <ComposedInput
              type="text"
              value={draftTitle}
              onValue={setDraftTitle}
              onBlur={(e) => {
                if (skipTitleCommit.current) {
                  skipTitleCommit.current = false;
                  return;
                }
                commitRename(e.currentTarget.value);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  skipTitleCommit.current = true;
                  commitRename(e.currentTarget.value);
                }
                if (e.key === "Escape") {
                  skipTitleCommit.current = true;
                  setEditingTitle(false);
                }
              }}
              autoFocus
              className="h-8 w-48 rounded-[9px] border border-[#c6f24b]/60 bg-[#0a0d13] px-2.5 text-xs font-semibold text-white focus:outline-none"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitRename()}
              className="grid h-8 w-8 cursor-pointer place-items-center rounded-[9px] bg-[#c6f24b] text-[#11141b]"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <CanvasHeaderTitle
            title={activeTitle}
            isZh={isZh}
            onOpenLibrary={() => setLibraryOpen(true)}
            onStartRename={startRename}
          />
        )}

        <span
          className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium sm:inline-flex ${
            saveStatus === "error"
              ? "border-rose-500/40 bg-rose-500/12 text-rose-300"
              : saveStatus === "saving" || saveStatus === "dirty"
                ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
                : "border-white/10 bg-white/4 text-white/50"
          }`}
        >
          {saveStatus === "saving" ? (
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
          ) : null}
          {saveLabel}
        </span>
      </div>

      {/* Collaboration controls and the primary flow action. */}
      <div className="flex items-center gap-2">
        <div ref={avatarSlot} />
        {nodeActivity}
        <CanvasNotificationButton isZh={isZh} />
        <button type="button" onClick={() => setSharingOpen(true)} className="h-8 rounded-[10px] border border-white/15 bg-white/4 px-3 text-xs font-semibold text-white/85 hover:border-[#c6f24b]/40">{isZh ? "分享" : "Share"}</button>
        {isFlowRunning ? (
          <button
            type="button"
            onClick={onStopFlow}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>
              {activeFlowCount > 1 ? `${isZh ? '全部停止' : 'Stop all'} (${activeFlowCount})` : flowWaveProgress
                ? `${isZh ? "停止" : "Stop"} (${flowWaveProgress.current}/${flowWaveProgress.total})`
                : isZh
                  ? "停止流程"
                  : "Stop"}
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={flowModelCount === 0}
            onClick={onRunFlow}
            className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-bold transition ${
              flowModelCount > 0
                ? "bg-[#c6f24b] text-[#11141b] shadow-[0_6px_18px_rgba(198,242,75,0.22)] hover:brightness-105"
                : "cursor-not-allowed bg-white/8 text-white/35"
            }`}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Run Flow</span>
          </button>
        )}
      </div>
    </header>
    {sharingOpen ? <CanvasShareDialog key={activeProjectId} canvasId={activeProjectId} isZh={isZh} onClose={closeSharing} saveBeforePlaza={saveBeforePlaza} /> : null}
    {libraryOpen ? (
      <CanvasLibraryDialog
        locale={locale}
        projects={projects}
        folders={folders}
        activeProjectId={activeProjectId}
        onClose={() => setLibraryOpen(false)}
        onOpen={onSelectProject}
        onCreate={(folderId) => {
          setLibraryOpen(false);
          onCreateProject(folderId);
        }}
        onRename={onRenameProject}
        onDelete={onDeleteProject}
        onMove={onMoveProject}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
      />
    ) : null}
    </>
  );
}
