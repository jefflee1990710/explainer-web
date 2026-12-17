# Canvas Plaza Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** 發佈可複製的 Canvas 快照。

**Architecture:** MongoDB 保存獨立快照。Server Actions 連接作者面板、公開列表與唯讀預覽。

**Tech Stack:** Next.js, React, TypeScript, MongoDB

**Spec:** docs/superpowers/specs/2026-12-17-canvas-plaza-design.md

## Global Constraints
僅擁有者發佈，確認展示權。保留現有連結。副本不含媒體。所有付費服務用 mocks。

## Review Focus
舊版本不得複製。來源刪除後不可見。內嵌網址不外流。AI 失敗保留輸入。登入後返回原作品。

### 1. 快照及 Server Actions
- [ ] `src/service/canvas/sharing/plaza.test.ts` 先測 `assert.doesNotMatch(JSON.stringify(graph), /private\.mp4/)`、權限、版本及刪除。執行 `npx tsx --test src/service/canvas/sharing/plaza.test.ts` 確認失敗。
- [ ] 在 `src/service/canvas/sharing/plaza.ts`、`src/presentation/actions/canvas-plaza.ts` 實作發佈、下架、列表、詳情和複製。共用介面在 `src/model/canvas-plaza.ts`。重跑測試應全過。
### 2. AI 與作者介面
- [ ] `src/service/canvas/sharing/plaza-ai.test.ts` 驗證 `assert.rejects` 無效回應和輸入過濾，先執行失敗再完成 `plaza-ai.ts` 及模型文件。
- [ ] `src/app/app/canvas/canvas-plaza-panel.tsx` 接入 `canvas-share-dialog.tsx`，驗證失敗保留手填值、重新發佈與下架。
### 3. 廣場
- [ ] `src/app/canvas-plaza/page.tsx` 與獨立 grid/dialog 元件接入列表、詳情、登入返回及複製。檢查手機與桌面，確認圖表唯讀、未登入可瀏覽。
- [ ] 執行 `npx tsc --noEmit`、變更檔 ESLint 和 `npx tsx --test 'src/service/canvas/sharing/*.test.ts'`，確認無新增錯誤。
