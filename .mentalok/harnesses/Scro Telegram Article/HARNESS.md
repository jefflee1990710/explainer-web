---
id: "47ad813b-ec27-41f0-8218-f2083e0823ac"
name: "Scro Telegram Article"
description: "將已發佈的 Scro SEO 文章分享到 Telegram：每篇獨立一則，直接上傳封面大圖，附粗體標題、Hook、簡介與文章 CTA。"
scope: project
workspaceId: "/Users/jefflee/.mentalok-work/projects/2eoZ70X7"
inputs:
  - name: "article_urls"
    type: string
    required: true
---

# Scro Telegram Article

當使用者要求把 Scro 文章分享到 Telegram 時使用。核准範例：[人像焦段](https://t.me/scro_aicg/25)、[商品打光](https://t.me/scro_aicg/26)。只參考格式，不修改範例貼文。

## 固定格式

每個文章網址獨立一則相片訊息。上方放該文章的 Feature Image，下方用同一則訊息的 HTML caption。預設英文，按使用者要求改語言。各段空一行。

```html
<b>{具體、有吸引力的文章標題}</b>

{用一個讀者會遇到的問題或有趣對比作 Hook}

{一至兩段簡介，說明文章示範甚麼、值得留意的細節及讀者可以學到甚麼。不要只寫一句，也不要貼出完整 Prompt。}

<a href="{文章公開網址}">{具體的行動呼籲} →</a>
```

## 發送檢查

1. 逐篇確認公開文章可讀，從 `featureImage` 或 `og:image` 取得正確封面，核對內容及網址。不放私人 Canvas 連結、不合併文章、不堆砌宣傳文字。
2. 使用 `sendPhoto` 以 multipart 直接上傳原圖，`parse_mode=HTML`，轉義動態內容，caption 解析後不超過 1024 字元。不可依賴自動連結預覽。缺圖時先回報，不改發純文字。
3. 只有明確要求公開發佈才傳到 Scro 頻道 `@scro_aicg`。草稿、儲存模板或私人預覽不代表公開授權。修改現有訊息時優先原位編輯，除非使用者指定重發。
4. 核對 Telegram 回傳的頻道、相片及文章連結，逐篇回報貼文網址。避免重複發送。
