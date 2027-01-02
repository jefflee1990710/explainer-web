export function installPrompt(locale: string, endpoint: string, secret: string | null, include: boolean) {
  const auth = include && secret ? `Authorization: Bearer ${secret}` : null;
  if (locale === "zh-Hant")
    return `請幫我安裝並連接 Scro MCP（Streamable HTTP）：${endpoint}\n${auth ? `請用安全的憑證管理設定以下標頭，不要回顯或寫入專案：\n${auth}` : "請用 OAuth 開啟 Scro 登入頁，等我授權。"}\n若無法直接安裝，請逐步指導我設定。連線後呼叫 list_canvases，讓我選擇或建立畫布，再問我要創作什麼。任何扣費操作都要先取得我的同意。`;
  if (locale === "zh-Hans")
    return `请帮我安装并连接 Scro MCP（Streamable HTTP）：${endpoint}\n${auth ? `请用安全的凭证管理设置以下请求头，不要回显或写入项目：\n${auth}` : "请用 OAuth 打开 Scro 登录页，等我授权。"}\n若无法直接安装，请逐步指导我设置。连接后调用 list_canvases，让我选择或创建画布，再问我要创作什么。任何扣费操作都要先取得我的同意。`;
  return `Install and connect Scro MCP via Streamable HTTP at ${endpoint}\n${auth ? `Use secure credential storage for this header. Never repeat it or write it to project files:\n${auth}` : "Open Scro sign-in via OAuth and wait for my approval."}\nIf you cannot install it directly, guide me through setup. Call list_canvases to verify the connection, let me choose or create a canvas, then ask what I want to make. Get my approval before spending credits.`;
}
