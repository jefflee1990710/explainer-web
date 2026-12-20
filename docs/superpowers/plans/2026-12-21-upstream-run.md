# Canvas Upstream Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 只在有過期上游時顯示兩個執行選項，讓付費重跑範圍透明。

**Architecture:** 共用純函式計算目標限定的重跑清單，沿用 CanvasRunPreview 報價與 startFlowRun(ids, true) 的指定範圍執行。單點仍走原有 onRunNode。

**Tech Stack:** React 19、TypeScript、React Flow、node:test。

**Spec:** `docs/superpowers/specs/2026-12-21-upstream-run-design.md`

## Global Constraints
中英雙語、沿用節點樣式與 Server Action。不新增依賴，不呼叫付費服務。每項測試先紅後綠，按任務分開提交。

## Review Focus
- 只有目標過期：不顯示選單。
- 遠端過期來源：包含必要中間節點。
- 菱形依賴及旁支：去重並排除旁支。
- 確認前圖變更或節點已鎖定：不擴大或靜默縮減付費範圍。
- 觸控及鍵盤：開選單不誤觸生成。

### Task 1: 計算路徑
- [ ] 在 `src/service/canvas/core/upstream.test.ts` 增加 `assert.deepEqual(upstreamRerunIds(nodes, edges, 'cut'), ['image','left','right','cut'])`，兩支共用 image；旁支及下游排除。另測只有目標過期回傳空陣列、循環不無限遍歷。
- [ ] 執行 `npx tsx --test src/service/canvas/core/upstream.test.ts`，確認缺少函式。
- [ ] 在 `src/service/canvas/core/upstream.ts` 匯出 `upstreamRerunIds(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], target: string): string[]`。用反向遍歷找祖先，再由過期祖先沿限定路徑向前走，依既有執行順序回傳可執行節點。沿用過期標記與 Director 限制。
- [ ] 重跑測試，通過後提交此任務。

### Task 2: 限定報價與確認範圍
- [ ] 在 `src/app/app/canvas/workspace/run-preview.test.ts` 測試指定清單含已完成中間節點、未定價項和目標，不包含旁支，鎖定或變更不得提交。執行 `npx tsx --test src/app/app/canvas/workspace/run-preview.test.ts` 確認失敗。
- [ ] 修改 `src/app/app/canvas/workspace/run-preview.ts` 和 `src/app/app/canvas/canvas-run-preview.tsx`，接受 `upstreamIds?: readonly string[]`，用完整圖報價、僅列指定項目，隱藏全圖模式切換。
- [ ] 在 `src/app/app/canvas/canvas-workspace.tsx` 和 `src/app/app/canvas/nodes/port-colors.ts` 提供 `onRunUpstream(target: string): void`，記錄畫布、目標及預覽範圍。確認時重算範圍及檢查鎖定，變動時要求重新預覽，否則傳入 `startFlowRun(ids, true)`。確認前不提交。
- [ ] 重跑報價及 `src/service/canvas/execution/runtime.test.ts` 測試後提交。

### Task 3: 節點選單
- [ ] 在 `src/app/app/canvas/nodes/model-node-card-run.test.ts` 驗證原有按鈕、雙語選項、數量及忙碌狀態；執行 `npx tsx --test src/app/app/canvas/nodes/model-node-card-run.test.ts` 確認失敗。
- [ ] 修改同目錄 `model-node-card.tsx`、`model-node-card-view.ts`、`model-node-card-run.tsx`，新增獨立 `model-node-run-menu.tsx`。有過期祖先時提供 hover、focus、觸控箭頭及 Escape；主按鈕和第一項呼叫原 handler，第二項只開預覽。
- [ ] 重跑上述測試、`npx tsc --noEmit`、`git diff --check`；手動確認滑鼠可移到選項、鍵盤及觸控可取消，無真實提交。通過後提交及審查整體差異。
