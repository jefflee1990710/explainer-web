# MCP Canvas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** MCP 創作前選取畫布並保留成果。
**Architecture:** 無狀態選擇憑證與共用 wrapTool 檢查。Canvas Agent 操作先在 working graph 執行，再交由 commitGraphEdit 儲存；使用既有執行服務。
**Tech Stack:** TypeScript, MCP SDK, Zod, MongoDB, node:test.

- [ ] 在 src/service/mcp/canvas.test.ts 先測試憑證隔離、過期與免選清單；執行 node --import tsx --test src/service/mcp/canvas.test.ts 確認失敗。
- [ ] 新增 canvas-selection.ts、更新 server.ts、各 *-tools.ts schema 及 wrap-tool.ts，重跑確認通過。
- [ ] 測試 canvas-tools.ts 的工作圖操作、版本與報價檢查，先確認失敗再串接編輯、復原、素材、工作流及執行服務。
- [ ] 測試 canvas-outputs.ts 的舊工具輸出去重，再串接持久化及背景回寫、重試。
- [ ] 補上使用範例和功能對照，執行 node --import tsx --test src/service/mcp/*.test.ts 與 tsc --noEmit，檢查變更範圍。