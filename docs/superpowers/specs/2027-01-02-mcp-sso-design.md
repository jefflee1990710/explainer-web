# Scro MCP 首次登入：通用 OAuth

範圍：Web `/api/mcp`，保留既有 API Key。無需改動 Scro Desktop。由支援 OAuth 的 MCP 客戶端處理登入指令、瀏覽器啟動、憑證保存和恢復呼叫。

1. 首次連線或 Agent 要求登入時，未授權的 MCP 請求回傳 401、WWW-Authenticate 及標準 protected-resource 與 authorization-server metadata。客戶端採用公開客戶端動態註冊、Authorization Code + PKCE S256，僅授權 Scro MCP。
2. 瀏覽器沿用 Scro `/sign-in` 和已登入的工作階段。以短效交易 ID 延續請求。授權畫面列出客戶端、回呼目的地、帳號、可用工具及費用影響，需本人同意，拒絕或逾時不發憑證。嚴格核對已註冊回呼、resource、state、工作階段與防跨站請求措施；限 HTTPS 或本機 loopback。
3. 同意後 Scro 顯示登入成功，約 1.5 秒後跳轉到客戶端回呼，保留手動繼續按鈕，不提前關閉視窗。客戶端以一次性授權碼交換短效 access token 和輪替 refresh token。Scro 只保存雜湊與授權紀錄，支援撤銷。回呼完成後嘗試關窗、無法關閉時的返回提示、權杖安全儲存及自動續接由客戶端提供，Scro 不能保證第三方介面行為。
4. 後續請求沿用同一授權身分與用量追蹤。重新連線優先刷新權杖，無效或已撤銷則重新授權。創作前仍需選擇或新建 Canvas，付費確認規則不變。

驗收：以 MCP SDK 和測試資料涵蓋發現、註冊、登入往返、同意與拒絕、交換與刷新、過期與撤銷、原金鑰相容、畫布選擇。分開報告未經真實第三方客戶端驗證的功能。