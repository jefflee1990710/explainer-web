---
id: "2aa465a1-025c-4f6d-8cf5-cb7186b6cdec"
name: "Scro IG Reel"
description: "依照已核准的 Scro Reel 版式製作 Instagram 短片：頂部品牌與大標題、中間按本次要求製作示範、下方粗體逐字對白及固定 PROMPT CTA。輸出直式 MP4 與可編輯 HyperFrames 工作流。"
scope: project
workspaceId: "/Users/jefflee/.mentalok-work/projects/2eoZ70X7"
inputs:
  - name: "brief"
    type: string
    required: true
  - name: "canvas_url"
    type: string
    required: false
  - name: "headline"
    type: string
    required: false
  - name: "assets"
    type: string
    required: false
  - name: "target_canvas_url"
    type: string
    required: false
---

# Scro IG Reel

使用者要求 Scro IG Reel 時，以本次 brief 決定故事、受眾、素材和畫面，固定下列視覺與交付規格。基準成片：https://9he1njomuxtmv8tb.public.blob.vercel-storage.com/canvas/9aCIBTWmoNaA5wQyGuxIKC8xP7Z2/Scro-Get-The-Prompts-DR1q3TdB3VQ87un7xPucpfRcwkuo9r.mp4 。只參照版式，不重用示範影片的題材或資料庫 ID。

## 固定版式（720×1280，其他解像度等比縮放）

- 9:16、30 fps、預設 30 秒。背景 #0C1018、面板 #12161F、品牌綠 #C6F24B。IG 安全區優先於所有舊片及腳本座標：上方 180px、下方 350px 只留背景，左留 48px、右留 108px 避開按鈕。全部內容及動畫最大範圍限制在 x48–612、y180–930，中心 x330。1080×1920 時上留 270px、下留 525px。新片直接按安全區排版，不要縮小整條片。
- 品牌 y186–230：左上 x52 y186 放 44×44 的 public/logo-mark.png 透明原圖和 Scro 字標，使用獨立 Sequence overlay。不要用純文字代替 Logo。
- 標題 y234–356：首幀即見兩行短而有力的英語 hook，第一行白色，第二行品牌綠。優先用 headline，否則從 brief 提煉痛點或結果。56px、900 字重，按重音從 94% 放大至 104.5% 再回 100%。過長先改短或縮字。其後每幕保留標題區，換成當幕重點。
- 中間 y362–782：依要求放作品、動畫、對比、產品或操作流程。只講一個創作難題，示範 Scro 如何解決，給足成品播放時間。需要 Canvas UI 時，用 HyperFrames 重畫點陣、卡片、插口、拖線、游標及 Run 掣；真實素材對位放入預覽框，不直接用截圖，不捏造結果。避免遮蓋下方字幕。
- 對白 y826 基線：Arial 900、40px 白字，1.2px 同色描邊，正在說的字用品牌綠。每組最多 4 詞、實測寬度 ≤540px、置中。以實際語音字級時間和片段偏移同步。放在可編輯 HyperFrames 圖層時關掉重複的 Sequence 字幕。
- 全程保留安全區內 CTA，不只放片尾。深色圓角框 x52 y842 w556 h82，第一行品牌綠 26px、第二行白色 22px，置中基線 y876、906。除非使用者指定修改，逐字保留以下兩行：

DM or comment “PROMPT” for the link

Copy the prompts and try them yourself.

## 每次製作

1. 檢查 brief 和素材，canvas_url 僅作唯讀來源。只有明確指定 target_canvas_url 才更新該畫布，否則建立獨立草稿。不可覆蓋基準作品。每次使用 Marketing/ 下獨立目錄，保存原始可複製 prompts、字幕時間及交付檔。確認 CTA 對應的 prompts 可提供；不擅自公開私人 Canvas、不宣稱已自動回覆。
2. 先寫短句旁白，預設英文 Bella、ElevenLabs conversational、1.3×，興奮有起伏、開場約 0.08s 入聲。參考節奏 0–4s hook、4–8s 核心素材、8–13s 做法、13–25s 實證、25–30s 邀請試用。按內容調整，不硬套舊片。實測聲長，有超時先改短再錄；時間戳按實際變速及停頓換算。
3. 用 Scro 原生 scro:hyperframes、scro:tts、ffmpeg:sequence 組成可編輯工作流。參考 Marketing/room-caption-cta.ts、Marketing/scro-pitch.ts 及 src/service/canvas/execution/motion/run.ts；前兩個是舊片專用，不要直接執行或沿用其固定 ID。以 parseMotionScene 驗證，runMotion 渲染，buildSequenceFfmpegArgs 合成，validateScdlGraph 檢查節點。更新前確認無進行中的工作、做版本檢查並保留歷史。
4. 輸出 H.264/AAC MP4，ffprobe 檢查音畫長度。抽查首幀、標題最大時刻、切鏡、對白高亮、末幀；檢查 Logo 和兩行 CTA 全程可見、無切字重疊。回覆成片及可編輯 Canvas 連結。只在明確要求時傳送到已驗證的私人手機 Telegram；不可用公開頻道作替代，不自動發布 IG、發群組或投放廣告。
