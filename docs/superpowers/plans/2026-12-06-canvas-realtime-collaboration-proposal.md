# Canvas 即時多人協作方案（待選型與確認）

日期：2026-12-06。此為探索及分期實作提案，不代表已實作或已部署。

## 結論與假設

建議 V1 使用 Vercel + Ably managed realtime + MongoDB：沿用既有授權與伺服器合併流程，新增 presence／游標／拖曳預覽，以及已提交圖形的即時通知。MongoDB 是正式資料來源；realtime 不直接決定權限、扣款、job 結果或永久圖形。

暫以每畫布 2–10 位活躍編輯者、桌面優先規劃；10 人是測試目標，不是現有產品限制。多人可同時操作不同節點；V1 同一文字欄位採衝突提示與保留草稿，不承諾 Google Docs 式逐字合併。若逐字共同編輯是首版需求，需在開工前改選 Yjs 文字同步設計。

## 現有程式的事實

- `src/app/app/canvas/workspace/use-shared-canvas-refresh.ts`：可見分頁每 8 秒 `router.refresh()`，不是真正 realtime。
- `workspace/use-canvas-document.ts`：本地操作、autosave queue、acknowledged graph、dirty epoch、三方合併與遠端快照 rebase；revision 實際用 `updatedAt` 時間。
- `src/service/canvas/use-cases/graph-edit.ts`：`commitGraphEdit` 以完整 graph CAS 最多重試 5 次；每次檢查成員身分、保護 running node 和伺服器 job 欄位。
- `src/service/canvas-agent/reconcile.ts`：遞迴合併物件欄位；陣列不可分割。同欄位衝突通常保留 server current，不能當作文字 CRDT。
- `workspace/use-personal-canvas-viewport.ts`：sessionStorage 保存每個 tab 的視角，不讓他人拖動自己的視角。
- `src/dao/canvas-sharing.ts`：Mongo transaction 處理邀請、成員撤回；`sharingRevision` 是權限交易序號，不應直接充當 graph revision。
- `vercel.json`：目前 `sin1`，有每分鐘提交／刷新 job cron。尚未驗證專案 Fluid Compute、WebSocket beta、provider 帳戶及方案額度。

## 選型比較

| 選項 | 優點 | 代價／適用條件 |
|---|---|---|
| Ably + 現有 Mongo commit（建議） | 游標／presence／跨 instance 分發可用託管連線；容易保留現有後端驗證 | 增加服務費；需要自己實作 graph protocol、衝突與可靠發布 |
| Vercel WebSocket beta + Redis | app 與 socket endpoint 同部署；控制協定及 session 撤銷 | 必須實作 presence TTL、跨 instance pub/sub、限流、重連與 fan-out；連線受 Function duration 限制 |
| Yjs + 託管 collaboration backend | 適合多人同欄位逐字編輯、CRDT 合併及個人 undo | 大幅改動 graph ownership／資料投影；必須把付費 job 狀態與 CRDT 分開，不能 Mongo snapshot 和 CRDT 雙向覆寫 |

Vercel 官方目前記載 Fluid Compute WebSocket public beta；Next.js 可用 `experimental_upgradeWebSocket()`，並非「Vercel 不支援 WebSocket」。beta API、duration、實際專案支援需在 Preview spike 驗證。無論選哪個 transport，不能把 room state 放在單一 Function 的記憶體。

## UI 與互動

頂欄：`畫布名稱  [已儲存]  ● 即時連線  [Jeff][Amy][+2]  [分享]`。

- Avatar stack：同一帳戶多個 tab 合併人數，popover 可顯示裝置／tab；以 `sessionId` 管連線，以 Firebase UID 管身分。名稱來自 server，不能信任 presence payload 的任意 display name。
- 游標：固定顏色、姓名標籤，pointer-events:none；傳送 flow/world 座標，接收端按自身 pan/zoom 轉回畫面位置。不傳 raw screen pixels。離開畫布送 cursor:null，隱藏分頁停止更新。
- 遠端選取：節點細框＋小頭像，「Amy 正在編輯」。本人的 selected 狀態維持本機，不能把他人的 selection 寫入 React Flow 本人 selection。
- 拖曳：遠端看到順暢的暫態位置；放開後正式 commit。預覽以每 session 的 sequence 去重，2 秒無更新即失效，不能用它覆寫正式節點資料。
- 顯示同一節點被他人拖曳的提示；此為 soft awareness，不是安全鎖。若兩人同時拖曳，server 接受結果為準，衝突方看到提示且保留自己的最後意圖供重試。
- 點頭像「移至此人位置」是一次性本機視角移動；持續跟隨可後續加入，預設不共享控制視角。
- 同欄位文字衝突：保留本機草稿，顯示遠端值／我的版本與「重新套用我的版本」。不得靜默丟字。V1 不做逐字文字合併。
- 連線與儲存為兩個狀態：連線中／已連線／重新連線／降級同步；另列儲存中／已儲存／待同步／儲存失敗。只有 Mongo ack 才顯示已儲存。
- 成員加入離開不逐次彈 toast；權限撤銷、儲存失敗、不可自動解決衝突才通知。狀態區用 aria-live=polite，游標移動不交給讀屏器朗讀。

## 資料與協定

### 1. Ephemeral presence

`{ protocolVersion:1, sessionId, seq, cursor:{x,y}|null, selectedNodeIds, editing:{nodeId,field}|null, viewport?, activity }`。

presence／游標／drag.preview 不寫 Mongo。身分使用 provider 綁定 clientId；服務端核發每個 canvas 的短期 capability。限制 selection 長度、數值有限且有界、訊息大小；不能接收 html、檔案 bytes、token、付費狀態等欄位。

初始游標與拖曳頻率合計每 session 不超過 15 次／秒，停止移動即不發送，以 requestAnimationFrame 插值呈現。斷線舊游標淡出，presence 失聯時間需配合 provider heartbeat 實測。

### 2. Durable edit

新增 `CanvasEditCommand = { protocolVersion:1, operationId, sessionId, baseRevision, delta }`；使用現在 graphDelta 的 before/after preimage 保留欄位衝突語意。不要只靠 baseRevision 拒絕所有併行編輯。

server 回覆 `{ operationId, revision, appliedDelta, conflicts:[{entityId,field,reason}], snapshotRequired? }`。只廣播 server 真正接受的 delta，不能廣播原始 client delta。

- `graphRevision`：每個畫布單調整數；已有資料讀取時缺省 0，第一個正式 write 原子遞增。`updatedAt` 保留列表排序用途。
- operation receipt：唯一 `(canvasId, actorUserId, operationId)`；重試相同 operation 取得原結果，不能再次套用。保留期限與 client replay 上限一致，例如 receipt 7 天、client 自動重播 24 小時；超齡草稿人工恢復。
- `canvas_realtime_outbox`：graph commit、revision、receipt、event 在同個 Mongo transaction 寫入。只能在 transaction 成功後發布；不能在可重試 transaction callback 內直接呼叫 provider。
- Outbox event：`{eventId, canvasId, revision, operationId, actorUserId, kind, acceptedDelta, createdAt, publishedAt?}`；支持 at-least-once，client 根據 revision/eventId 去重。
- 發布正常路徑在 commit 後做有時限嘗試；失敗不把已保存變成失敗。`after()` 可加速重送，持久 outbox + cron 才負責恢復。現有每分鐘 cron 代表故障恢復可能約一分鐘，不能承諾此時仍毫秒同步。
- 大型導演／agent 批次更新超過 provider payload 上限時只發 snapshot-invalidated + revision，client 用受驗證 endpoint 抓快照。圖片／影片仍經 Blob URL，realtime 不傳媒體 bytes。

### 3. 初次加入與重連

1. 驗證 Firebase session、canvas membership，取得 room token／權限 epoch。
2. 先訂閱並暫存事件，再 GET snapshot+revision；丟棄 <= snapshot revision 的事件，依序套用後續事件，避免加入瞬間漏資料。
3. 每次 HTTP ack 與 remote event 都進同一 client reconcile queue；remote apply 不觸發 autosave echo。
4. revision 跳號／重連無法恢復時，重新抓快照再 rebase 未確認本機 delta；不採用最後到達事件即覆寫的做法。
5. operationId 相同的 echo 只確認已保存；本人的 drag preview 在該 commit 確認時清除，過期預覽不得蓋過較新 revision。

### 4. 權限與通道

- 建議分開 `canvas:{id}:epoch:{n}:presence`、`:preview`、`:commits`。client 只能在前兩者發送有限暫態資料，commits 僅 server 可 publish。
- token endpoint 每次核發／續期檢查現有 owner/editor membership，clientId 綁 Firebase UID。Preview / Production 使用不同 provider app 或不可重疊 namespace。
- Server 每次 edit、生成、取得快照仍檢查 membership；socket token 不能取代 DB 授權。
- 撤銷成員後，舊 token 可能仍能訂閱。使用獨立 `collaborationEpoch`，在成員移除 transaction 一起遞增，後續所有事件只發往新 epoch，剩餘成員重新驗證加入新 room。舊 room 不發新資料。
- 嚴格檢查並發 publisher：不得在提交前讀取 epoch 後直接延遲發往舊 room。outbox publisher 的 epoch 讀取／發布與撤銷必須有序（每畫布 dispatch lease／fencing 或 provider 強制撤銷確認）；尚未完成這個 gate 不可宣稱即時撤權安全。已發出的資料無法回收。
- epoch cutover 的 provider 撤銷與 join 方式需 Preview spike 驗證；失敗時 fail closed，暫停該 room 分發並用授權 HTTP 同步。

## 所有正式寫入的整合

不能只改 `saveCanvasEditorAction`。先列出所有 `canvas_projects` writer，要求它們共用 revision/outbox commit contract：

- editor node/edge/group 更新、刪除、欄位設定；
- Canvas Agent／SCDL／undo／導演展開；
- flow start/stop、job webhook/poll、生成輸出與成本回執；
- metadata／title、分享撤銷、專案刪除。

非 graph 欄位可以用 metadata event，但所有會改 graph 或 execution overlay 的路徑都必須讓 client 知道。不能保留一部分 writer 直接改 Mongo 卻不增 revision。先統一 writer 再降低 polling。

生成沿用 server claim／扣款權限，兩人點同一節點只允許一次有效 claim。事件只呈現 job 結果，不接受 client 偽造結果；他人收到結果不應觸發再次執行。undo 只逆轉本人 accepted delta，保留既有 preimage 安全檢查。

## 程式更新位置

| 位置 | 工作 |
|---|---|
| `src/model/canvas-collaboration.ts`（新增） | command/event/presence/connection/conflict schemas |
| `src/model/canvas.ts`、`canvas-dto.ts`、serializer | graphRevision、collaborationEpoch；不暴露 internal receipts |
| `src/dao/canvas-collaboration.ts`（新增） | transaction receipts、outbox、必要索引與 TTL |
| `src/service/canvas/use-cases/graph-edit.ts` | 共用正式 commit 與 revision，保留成員 CAS 和 job 保護 |
| `src/service/canvas/collaboration/`（新增） | token 授權、snapshot/delta replay、publish adapter、outbox dispatcher |
| `src/app/api/canvas/[canvasId]/realtime-token/route.ts`（新增） | 同源驗證、短期 room token、no-store |
| `src/app/api/canvas/[canvasId]/snapshot/route.ts`（新增） | 授權快照／revision；限制重抓頻率 |
| `src/presentation/actions/canvas.ts` | 接受 command、operationId，回傳結構化 ack/conflict |
| `workspace/use-canvas-document.ts` | 單一 local/remote queue、delta batching、rebase、pending draft、避免 echo |
| `workspace/use-canvas-collaboration.ts`（新增） | provider connection/presence、重連、buffer/replay |
| `canvas-collaborators.tsx`／`canvas-remote-cursors.tsx`（新增） | avatars、游標／選取 overlay，與 graph render 分離 |
| `canvas-topbar.tsx`／`canvas-workspace.tsx` | 連線狀態及協作 UI 整合 |
| `workspace/use-shared-canvas-refresh.ts` | 改為斷線 fallback＋低頻 revision consistency check |
| sharing DAO、job／agent／worker writers、cron route | 權限 epoch、server change events、outbox 恢復 |

開始實作前需確定各 writer 的實際函式及 transaction 邊界，這是 Task 1 的交付物，不以此表假裝已完成全面審計。

## 錯誤處理

| 狀況 | 行為 |
|---|---|
| realtime 中斷、HTTP 還正常 | 保留 HTTP 儲存，顯示降級同步，約 8 秒 fallback；舊游標淡出 |
| 完全離線 | 允許本機編輯，pending operations 保存 IndexedDB（user+canvas+session）；顯示尚未儲存，停用付費生成 |
| IndexedDB 滿／不可用 | 明確提示草稿僅在記憶體，提供下載；不得顯示已儲存 |
| reconnect | 指數退避＋jitter（約 1–30 秒）；重新授權、補快照、重播可合併 pending operations |
| DB 已提交、HTTP ack 丟失 | 以相同 operationId 重送，讀既有 receipt，避免重複新增 |
| DB 已提交、發布失敗 | 保持已儲存；outbox 重送，client revision check 補回 |
| 事件重複／亂序／缺號 | 去重、短暫 buffer；無法補齊則快照 rebase |
| 同欄位衝突 | 保留 server accepted value 和本機草稿；顯示可操作 conflict UI |
| 權限撤銷／canvas 刪除 | 停止 publish、subscribe、save、run；清除畫布呈現與該 room 緩存，回列表；不對已撤權者提供新的 server 資料 |
| 未保存草稿且撤權 | 停止自動重播；本機草稿處理政策於產品確認，不擅自上傳／重新授權 |
| schema/protocol 不相容 | 停用寫入，提示重新載入；新舊版本在滾動部署期間至少相容上一版 |
| 429／provider cap | 游標／drag 降頻或丟棄；正式 edits 保留並退避，不能當暫態資料丟棄 |
| tab 崩潰或關閉 | 依 provider presence TTL 清除 session；不依賴 unload 寄送成功 |

## 分期實作與驗收

### Phase 0：選型 spike 與 writer inventory
- 列出所有 graph/job writer，定義正式 event 與 revision 所有權；審核 Mongo replica-set transaction 與現有 contention。
- Preview 驗證 chosen provider 的 token、撤權、兩 tab cursor、連線恢復、namespace 隔離；驗證實際 Vercel plan／Fluid Compute。
- Gate：資料授權與 room cutover 可測，才能選定 transport。不得先上線看似即時卻能讓被移除成員持續讀取的版本。

### Phase 1：durable commit protocol
- revision、operation receipt、outbox、結構化 conflicts；舊 canvas lazy migration。
- 寫測試：併行改不同欄位、同欄位衝突、重複 command、commit 後斷網、撤權與 commit 競爭、發布失敗恢復。
- Gate：同一 accepted revision 所有 client 重建一致，既有生成／扣款測試通過。

### Phase 2：presence 與 UI
- avatars、游標、選取、drag preview、狀態提示；local selection／viewport 分離。
- 寫測試：不同 zoom/pan 的 cursor 對齊、多 tab、離開／隱藏 tab、preview timeout、無障礙、pointer overlay 不阻擋點擊。

### Phase 3：live edits 與所有 writer
- 單一協作 hook 串現有 save/rebase；遠端 commit 不 echo、不覆蓋本機後續輸入。
- editor/agent/SCDL/jobs/undo 同步接上 outbox；多步導演結果一次 atomic batch。
- drag 期間暫態 preview；drag end 立即 durable commit。文字短 debounce（起始 250–400ms，實測調整），大圖避免整張 graph 每次廣播。

### Phase 4：恢復、測量與 rollout
- IndexedDB pending draft、重連補洞、限流、epoch 撤權、fallback polling、Feature flag kill switch。
- Playwright 多個 browser contexts、獨立帳戶＋兩個 deployment／instance；不能只測同一 tab 或同一 process。
- 場景：2／5／10 人、100／500 nodes，拖曳與文字並行；斷網／重複／亂序／publish 失敗；工作中部署；editor 被移除；兩人點生成；Agent 同時插入／刪除節點。
- 驗收目標（需實測，非承諾）：區域內游標 p95 <150ms、拖曳預覽 <200ms、commit 到其他人可見 p95 <500ms（不含 debounce）；健康網路下重連一致 <5 秒。0 次跨 canvas 泄漏、0 次重複扣款、衝突不靜默丟稿。
- 漸進開啟：內部帳戶 → 少量共享 canvas → 全部；觀測 save latency、revision gap、outbox age、reconnect rate、conflict rate、provider publish errors。rollback 關 realtime 回舊 HTTP 路徑，保留 revision/outbox schema，相容舊 client。

## 部署與成本

- 預計新增 `ABLY_API_KEY`（server only）及環境隔離 namespace／feature flag；Production 與 Preview 憑證分開。不讓 provider key 出現在 NEXT_PUBLIC。
- Outbox runner 可以用 Vercel Cron／現有 worker 的有界 dispatch task；確認實際排程 SLA 後決定。初版不依賴常駐 Mongo change stream 在每個 Function 持續訂閱。
- 上線前先建索引、部署可讀舊 schema 的 server、再啟用 client realtime；回滾時不刪 receipt 或 pending operations。
- 成本按活躍連線分鐘、publish＋fan-out delivery、Vercel writes、Mongo transactions／outbox 計算。例：10 人各 15Hz，同房每人收另外 9 人，約 150 publish/s、1350 recipient deliveries/s；游標靜止不送、隱藏 tab 暫停是必要控制。實際供應商計費單位與額度需確認，不能把此估算當月費報價。
- 不以縮短 `router.refresh()` 到 100ms 代替協作，也不讓游標寫進 Mongo autosave。

## 待確認的產品決策

1. 首版是否要求兩人同時編輯同一文字欄位且逐字合併？本提案以欄位衝突提示為預設。
2. 是否接受 Ably 託管服務？若只允許 Vercel＋現有供應商，改採 native WebSocket＋外部 Redis，工程範圍增加。
3. 預期單畫布最大活躍人數／常見節點量，用於驗證 fan-out、limits、成本，不阻擋目前探索。

## 官方資料

- https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections （讀取時標示 2026-10-01 更新；WebSocket beta、Next.js upgrade API、跨 instance 與 duration）
- https://vercel.com/docs/functions/limitations （Function duration／request limits）
- https://ably.com/docs/auth/capabilities （channel capability、client 權限、既有連線不會因 key capability 調整立即更新）

以上來源於本次讀取驗證；套件 API 與價格仍需在選型 spike 按實際安裝版本核對。
