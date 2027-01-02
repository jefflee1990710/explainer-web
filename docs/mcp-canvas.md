# Scro MCP Canvas

將支援 Streamable HTTP 的 MCP 客戶端連到 Scro 網站的 `/api/mcp`。支援 OAuth 的客戶端只需輸入網址，保留手動 Bearer key 相容性。更新後重新連線並重新整理工具清單。`/api/v1/mcp` 是管理金鑰的 API。

## 客戶端流程

1. 新對話讀取初始化 instructions，呼叫 `list_canvases({})`，必要時傳回 `nextOffset` 作為下一次的 `offset`。若客戶端無法自動詢問，請在其自訂指示中加入：「開始創作前列出畫布，詢問要使用哪一張或新建，等待我的選擇。只有一張也要先問。」使用者取消時停止。
2. 根據使用者回答呼叫 `select_canvas({id})` 或 `create_canvas({title})`。只在該對話保留 `canvasSelection`。回傳 `shared: true` 時先說明成果會讓協作者看到。簽署憑證有效八小時，與帳號、金鑰、畫布綁定。HTTP 無狀態，無法驗證詢問是否實際發生；請勿跨對話重用。切換畫布時取得新憑證。`CANVAS_SELECTION_REQUIRED` 表示應停止創作、詢問並重新選擇。
3. 讀取 `canvas_read({canvasSelection})`，取得 `revision`。用 `canvas_operations({})` 查可用操作，傳入 `{name:"add_prompt_node"}` 查詳細參數。例如：

```json
{"canvasSelection":"<從選擇回應取得>","revision":"<從 canvas_read 取得>","steps":[{"name":"add_prompt_node","input":{"text":"清晨的香港街道"}}]}
```

這是 `canvas_edit` 的參數。每次編輯後重新讀取圖；遇到衝突應先核對最新內容。多步操作使用工作圖，完成後才送出一次儲存。

| 能力 | 工具或操作 |
|---|---|
| 模型、素材、輸入與設定 | `canvas_catalog`、`canvas_library`、`add_media_node`、`add_model_node`、`update_node` |
| 節點、連線、群組、排列、剪輯與 SCDL | `canvas_edit`；完整操作名稱和參數以 `canvas_operations` 為準 |
| 復原 | `canvas_undo` 加上最近一次編輯的 `undoId`；舊工具回寫可用 `callId` |
| 工作流 | `canvas_workflows`、`canvas_save_workflow`、`canvas_apply_workflow`。可指定群組、個人版本或可攜式 JSON、CSV 變數 |
| 匯出 | `canvas_read` 的 `scdl` 或 `portable` 選項；`export_video` 建立渲染步驟，仍需執行 |
| 執行 | `canvas_request_run` 加上 `revision`、`mode: run / rerun`、`scope: nodes / upstream / all`；前兩種指定 `nodeIds`。使用者在回傳網址的 Canvas 預設助理對話確認，必要時重新載入。`submitted:false` 表示尚未提交。既有 Director 功能限制仍有效 |
| 進度與停止 | `canvas_read` 取得節點狀態與結果；`canvas_stop` 需 `flowRunId`。重試需重新報價 |

## 舊整合及部署

60 個舊創作與修改工具須帶 `canvasSelection`；24 個舊查詢可直接使用。`get_video`、`preview_video`、`list_tasks`、Life 清單僅回傳快照。需要推進生成時使用對應刷新工具。帳戶資源仍屬原帳戶，刪除等操作不受畫布隔離。選擇不代表同意扣費，既有生成工具保留各自的費用確認規則。

支援的舊成果會以文字、媒體或 Scro 資源 ID 加入畫布。若有同步資訊，讀取第二個 MCP text 區塊。`pending`、`retry_pending` 可在原畫布使用 `canvas_sync({canvasSelection,callId})`；`delivery_not_recorded` 請保留成果，勿重新提交生成。只有能識別的輸出會自動轉換；個別工作沒有可追蹤 ID 時請從素材庫加入。帳戶設定變更不建立節點。

所有服務實例設定相同的 `MCP_CANVAS_SECRET`；未設時使用 `CRON_SECRET`。確認 MongoDB 支援交易與索引，並保持 `/api/cron/refresh-jobs` 每分鐘執行。`mcpCanvasDeliveries` 每輪最多處理 25 筆，24 小時後到期。回寫前再次核對畫布權限。部署前請以真實客戶端驗證詢問及確認畫面，並在測試環境確認供應商回傳、背景處理和共用權限。

## 首次登入與續期

在支援 OAuth 動態註冊及 PKCE S256 的 MCP 客戶端新增 `https://www.scro.io/api/mcp`，不設定 Authorization 標頭。要求助理「登入 Scro」或使用客戶端的連接功能。首次 401 會提供資源探索網址；瀏覽器開啟 Scro 登入與授權頁。確認帳號、客戶端及回呼目的地後才允許連接。若登入未完成或已過 10 分鐘，從客戶端重試。

授權碼有效 60 秒且只能使用一次。Scro 顯示登入成功後，約 1.5 秒會自動返回客戶端。若未跳轉，請按「返回 Agent」。客戶端負責交換並保存權杖、自動刷新、關窗與恢復呼叫；確認連線完成後才可手動關窗。請勿在聊天中貼上任何權杖。存取權杖有效 1 小時；有要求 refresh_token 的客戶端每次更新後須替換兩個權杖，更新權杖閒置 30 天即失效。可從 `/app/mcp` 撤銷 OAuth 連線。舊版 API Key 仍可使用。

部署時 `NEXT_PUBLIC_APP_URL` 必須對應實際提供 MCP、登入與 OAuth 的同一公開 HTTPS 來源；本機開發可用 localhost。註冊回呼限公開 HTTPS 或 HTTP loopback，須完整匹配。OAuth 請求需帶 `resource` 指向此來源的 `/api/mcp`。授權不取代選畫布或費用確認。
