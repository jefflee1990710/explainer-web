# Canvas history integration evidence

2026-12-14；canvas-integration-engineer。測試使用已安裝工具，未下載、未讀取環境 DB 設定、未連線 live DB。

- `node --experimental-test-module-mocks --import tsx --test src/app/app/canvas/canvas-history-interaction.test.ts src/app/app/canvas/workspace/canvas-history-refresh.test.ts src/service/canvas/history/mongo.integration.test.ts`：3/3 通過，無 skip。
- 真實 Mongo 7.0.12：啟動獨立 loopback 隨機埠、臨時資料目錄、單節點 replica set。兩個 concurrent transaction 寫入序列為 baseline 1、版本 2、版本 3；最終 title 與最新差異相符，version 3 的 before 等於 version 2 的 after。注入 revision insert 失敗後，project title 未改、history 仍為三份。測試結束關閉自己建立的 DB 並清除資料夾。
- React 19 + jsdom：server actions 用 Node 模組 mock 隔離，未走 auth 或 DB。驗證初始 focus 在 close、Load more、展開差異、同 refresh token 不重查、提交 token 與手動 refresh 會查詢、Escape 呼叫關閉。
- `canvas-history-refresh.test.ts` 在改 production 前實際失敗，改為 useCanvasDocument 回傳 acknowledged server updatedAt token 後通過。800ms debounce 未更動。
- `safety.test.ts` 兩項先實際失敗：nested object/unknown toolParams 洩漏、before/after 各 9MB 導致 revision BSON 超過 16MB。交由主代理完成 diff/DAO 保護後應重跑；不應將未重跑當成成功。
- 新增測試定向 eslint：0 errors、0 warnings。
- workspace 原有 4 個 lint errors 仍存在（兩個 useMemo、handleRefreshModels、effect setState），與 refresh token 變更無關。use-canvas-document 原有 15 個 hooks dependency warnings 仍存在。

互動測試需要 `--experimental-test-module-mocks`；沒有 flag 時明確 skip。Mongo 測試僅在本機 `/usr/local/bin/mongod` 已存在時執行，其他環境明確 skip，不自動下載。jsdom 沒有安裝 optional @types/jsdom，測試匯入處局部 `@ts-expect-error`，沒有改 production typings。

限制：沒有實體瀏覽器 Tab traversal 或畫面檢查；jsdom 驗證 focus API 與 Escape。真實 Mongo 測試覆蓋 recordCanvasRevision 與同 session project write 的原子性，不是所有 server action 的端對端驗證。

## 補完驗證（canvas-history-engineer）

已將 job-ledger 的 completed 更新移到 project/revision 成功提交之後；project/revision 寫入拋錯時 job 保持 running，下一次可以重試。這不是三份文件同一 transaction；project 與 revision 維持原本同 session 原子寫入。若最後 job 更新失敗，可重試；內容相同不新增 revision。既有 expectedJobId guard 保留。

安全性：settings 僅保存已宣告 scalar；toolParams 依模型 catalog allowlist 保存 scalar，未知／巢狀物件不保存。Revision BSON 超過 8 MiB 時捨棄 detail、保留 counts/metadata 並設 detailsTruncated；不嘗試寫入超過 Mongo 16 MiB 的差異文件。前後各 9MB 的原始 safety assertion 已通過。這不解除 canvas project 自身的 Mongo document 大小限制。

讀取 user 時 projection 限 `_id:0, clerkUserId:1, name:1`，回傳 display name，空白／含 @ 的名稱使用 UI 中性 fallback。欄位標籤及過大提示依既有 zh-HK/en 慣例處理。已閱讀 ui-ux-pro-max SKILL.md、quick-reference accessibility，執行 `python3 /Users/jefflee/.agents/skills/ui-ux-pro-max/scripts/search.py 'keyboard focus return dialog' --domain ux`；保留非模態抽屜及既有焦點行為。

實際命令與結果：

```sh
node --experimental-test-module-mocks --import tsx --test src/service/canvas/history/*.test.ts src/service/canvas/execution/{job-ledger,executor,sharing,ffmpeg-fusion}.test.ts src/service/canvas/use-cases/graph-edit.test.ts src/app/app/canvas/canvas-history-interaction.test.ts src/app/app/canvas/workspace/canvas-history-refresh.test.ts
# 83 passed, 0 failed, 0 skipped；含本機 disposable Mongo replica set。
node --experimental-test-module-mocks --import tsx --test src/service/canvas/use-cases/shared-graph.test.ts src/app/app/canvas/{canvas-sharing-ui,canvas-history-ui}.test.ts src/service/canvas-agent/shared-history.test.ts
# 8 passed, 0 failed。
npx tsc --noEmit
# 無 diagnostics。
npx eslint src/dao/canvas-revisions.ts src/model/canvas-history.ts src/service/canvas/history/{diff,read,safety.test,persistence.test}.ts src/service/canvas/execution/{job-ledger,job-ledger.test}.ts src/app/app/canvas/{canvas-history-panel.tsx,canvas-history-labels.ts,canvas-history-interaction.test.ts}
# 0 errors / 0 warnings。
node --experimental-test-module-mocks --import tsx --test $(rg --files src/service/canvas src/service/canvas-agent src/app/app/canvas | rg '\.test\.(ts|tsx)$')
# 935 tests: 926 passed, 9 failed, 0 skipped。
```

擴大 suite 的 9 個失敗：explainer-director-card.test.ts 六項（CopyNodeButton mock 缺少 nodes，undefined.find）、text-model-picker.test.ts 一項（預期 $3/$15，但目前模型顯示 $6/$30）、sequence-broll-ui.test.tsx 一項（HTMLTextAreaElement setter 作用於不同元素）、canvas-agent/user-updates.test.ts 一項（Seedream 模型新增受 Explainer planning 限制）。這些失敗位置不涉及本次 history 修改，未改動它們；未用乾淨 checkout 對照，因此不宣稱已證明全部為既有失敗。完整輸出留於本機 `/tmp/scro-canvas-history-suite.log`。沒有執行整個 repository 所有其他領域測試。

TDD 證據：原兩項 safety 的失敗見上節，現在已觀察通過。job-ledger 測試加入 project/revision 拋錯後保持 running、再重試完成的 assertion；目前僅能確認最終通過，不將不完整的先前輸出當作可靠 red 紀錄。互動測試另驗證 Canvas title、Collaborator、過大提示，且截斷內容不誤顯示 baseline。

部署前需要支援 transactions 的 Mongo replica set（或相容 sharded cluster）、snapshot read / majority write，及 canvas_projects、canvas_revisions 的讀寫權限。首次使用會建立 canvas_revisions collection 與 unique `{canvasId:1,version:-1}` index，部署帳號需有對應建立權限，或預先佈建並確認程式 createIndex 可成功。需要 users 安全欄位讀取權限。

尚未驗證：實體瀏覽器 Tab traversal、視覺對比及全程登入 server action E2E；未做正式部署、Git mutation、付費 API 或 live DB 呼叫。

## 主代理复核（2026-12-13）

- `node --experimental-test-module-mocks --import tsx --test`（history safety/diff/persistence/mongo.integration、job-ledger、executor、sharing、ffmpeg-fusion、graph-edit、history interaction/refresh、shared-graph、canvas-sharing-ui、canvas-history-ui、shared-history）：**91 passed, 0 failed, 0 skipped**。
- `npx tsc --noEmit`：exit 0。
- 變更檔 targeted ESLint：0 errors / 0 warnings。
- 9 項擴大 suite 失敗已用 `git stash push -u` 暫時移除本次全部未提交變更後重跑同四個檔案比對：**基線同樣 9 failed（16 tests, 7 passed）**，本次工作樹亦為 9 failed，故確認與版本歷史無關（既有 mock、價格預期、DOM setter、Seedream 限制問題）。stash 已回存，20 項變更完整保留。
