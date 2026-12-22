# Canvas Depth Estimation + 2.5D Reconstruction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 讓使用者從同一張原圖多次取景、免費匯出 PNG，確認報價後取得 AI 成品。

**Architecture:** 兩個 Scro 模型卡共用既有 image 連線，深度節點走背景任務，重建節點用瀏覽器 Three.js 保存機位而非網格。生成沿用 Sketch to Image 的模型轉派，在伺服器鎖定快照、素材和報價。

**Tech Stack:** Next.js、React、TypeScript、Three.js、MongoDB、Vercel Blob、fal.ai 候選、node:test。

**Spec:** [已確認設計](../specs/2026-12-22-depth-reframe-design.md)

## Global Constraints

- 以下 C=`src/service/canvas`，U=`src/app/app/canvas/nodes`；命令從 explainer-web 根目錄執行。
- 不呼叫 Higgsfield；開發用 mock 和合成輸入，未核價不提交付費任務。無深度服務時仍可接外部灰階圖。
- 不新增公開 REST；用 Server Actions、既有授權及退款流程。UI 每個新元件獨立檔案，含 hooks 用 `use client`。中英雙語。
- 各任務只提交列出的相關變更；模型、費率或後處理有變即同步 `pipeline-models.md` 和 `AGENTS.md`。

## Review Focus

1. 同尺寸換原圖不能繼續使用舊深度或舊報價（1、5）。
2. 手機 EXIF 旋轉與供應商縮圖不可造成錯位（2）。
3. 前景遮擋邊界不得拉出跨深度長三角形（3）。
4. GPU context 遺失或跨域讀圖失敗不可扣費或損失設定（4）。
5. 多人同時確認、重試、失敗不能重扣或覆蓋成功成品（5）。

---

### Task 1：圖片埠與版本契約

**Files:** 新增 `C/core/depth-reframe.ts`、`C/core/depth-reframe.test.ts`；修改 `C/core/graph/{inputs,ports}.ts`、`C/core/{tool-constraints,model-restrictions}.ts`、`C/catalog/{scro-models,model-names}.ts`。

**Interfaces:** `scro:depth-estimation` 只收 `originalImage`；`scro:depth-reframe` 必收 `originalImage`、`depthMap`，選填 `refImages`、`prompt`。`ResolvedCanvasInputs` 新增同名可選 URL 字串；`validateDepthPair(original: DepthSource, map: DepthSource): string | null`，`DepthSource = {width:number; height:number; version:string; derivedFrom?:string}`，版本由伺服器依實際來源輸出識別。模型未接通前不開放執行。

- [ ] 寫 `rejects stale depth`：`const a={width:640,height:480,version:'v2'}; assert.ok(validateDepthPair(a,{...a,derivedFrom:'v1'})); assert.equal(validateDepthPair(a,{...a,version:'external'}),null)`。另測 `assert.ok(validateDepthPair(a,{...a,width:320}))`，圖測試覆蓋重複接線被拒、倒序接線仍按埠解析、原圖與深度不混入 refImages。
- [ ] 執行 `npx tsx --test src/service/canvas/core/depth-reframe.test.ts`，應因缺少契約失敗。
- [ ] 建立雙語模型定義與單連線 image 埠，更新解析及必填判斷；已知來源比較版本，外部圖保留手動對齊責任。Assistant 可規劃未完成連線，不得直接執行重建。
- [ ] 重跑上述命令及 `npx tsx --test src/service/canvas/core/graph.test.ts`，應全通過。
- [ ] 提交 `feat: 定義深度與重新取景圖片埠`。

### Task 2：伺服器深度圖處理及啟用門檻

**Files:** 新增 `C/execution/depth-estimation.ts`、同名 `.test.ts`；修改 `C/execution/providers/scro.ts`、`C/execution/scro-dispatch.ts`、`C/execution/jobs/{submit,poll,prepare-quote}.ts`、`C/catalog/pricing.ts`、`C/execution/executor.test.ts`、兩份模型文件。

**Interfaces:** `normalizeDepth(png: Buffer, width: number, height: number, nearWhite: boolean): Promise<Buffer>`；`submitDepth(imageUrl:string): Promise<{requestId:string}>`、`pollDepth(requestId:string): Promise<{status:'pending'}|{status:'done';url:string}>`，終止錯誤走既有失敗路徑。產出 Task 1 的 `derivedFrom` 與 Blob PNG。

- [ ] 寫 `orientation and normalization`：EXIF 6 的 640×480 圖正向尺寸 `assert.deepEqual(size,[480,640])`；同構圖小灰圖重採樣後 `assert.deepEqual([near,far],[255,0])`。彩圖、純色、裁切比例錯誤、超限解碼均 `await assert.rejects(run)`。未核價 `assert.equal(submits,0); assert.equal(debits,0)`。
- [ ] 跑 `npx tsx --test src/service/canvas/execution/{depth-estimation,executor}.test.ts`，確認新測試紅燈。
- [ ] 核對 [fal 文件](https://fal.ai/models/fal-ai/image-preprocessors/depth-anything/v2/api) 及可用樣本。單調灰度、固定方向、完整構圖、商用條件、GPU 成本與固定報價須有證據並獲費率批准；任一未滿足，目錄和伺服器均拒絕付費估算，不阻塞 Tasks 3–5。不得以零元替代未知價格。
- [ ] 用既有媒體授權及大小限制校正原圖方向，以伺服器 FAL_KEY 提交 `image_url`，持久化請求 ID 後輪詢 `image.url`，驗證並轉存 Blob。沿用背景任務、歷史、下載及失敗退款；mock 覆蓋 pending→done、重試不重送、失敗只退款一次。
- [ ] 重跑上述測試，確認零失敗且無外部請求；同步文件記錄實際啟用狀態和費率證據。
- [ ] 提交 `feat: 加入受報價保護的深度估算任務`。

### Task 3：可重現的 2.5D 投影

**Files:** 新增 `U/reframe-camera.ts`、`U/reframe-scene.ts`、`U/reframe-camera.test.ts`；修改 `package.json`、`package-lock.json` 和 `C/core/depth-reframe.ts`。

**Interfaces:** 共享 `CameraV1` 為版本 1 的有限數值參數（平移、距離、環繞兩軸、pan/tilt/roll、焦距、深度強度、位移幅度、pivot UV）；`preset(name:Preset):CameraV1`、`buildMesh(gray:Uint8Array,w:number,h:number,strength:number):THREE.BufferGeometry`；`createScene(canvas:HTMLCanvasElement, original:ImageBitmap, depth:ImageBitmap):ReframeScene`，提供 `render(camera:CameraV1):void`、`exportPng(camera:CameraV1):Promise<Blob>`、`dispose():void`。

- [ ] 寫 `identity and parallax`：`assert.ok(maxPixelError < 0.5); assert.ok(Math.abs(nearShift)>Math.abs(farShift)); assert.equal(crossEdgeFaces,0)`；測橫直圖、強度變化、FOV 往返、七個預設重設與序列化還原 `assert.deepEqual(restored,camera)`。
- [ ] 跑 `npx tsx --test src/app/app/canvas/nodes/reframe-camera.test.ts`，確認缺模組失敗。
- [ ] 安裝 `npm install three` 和 `npm install -D @types/three`。固定原相機，用正深度乘原像素射線重建位置，保留 UV、sRGB 及無燈光材質。深度跳變斷面，僅窄縫延伸鄰近背景，大洞顯示警示。Distance 與 Dolly 同一狀態，FOV 由固定感光尺寸與焦距換算。
- [ ] 實作 Original、Slight Left/Right、High/Low Angle、Close Up、Wide Shot；預覽降採樣，匯出離屏原比例 PNG，清理 GPU 及 bitmap。
- [ ] 重跑投影測試至全綠。
- [ ] 提交 `feat: 建立 Three.js 深度網格及相機控制`。

### Task 4：互動編輯器及免費匯出

**Files:** 新增 `U/reframe-fields.tsx`、`U/reframe-editor.tsx`、`U/reframe-controls.tsx`、`U/reframe-fields.test.tsx`；修改 `U/model-node-card-fields.tsx`。參考 `U/sketch-fields.tsx` 與 `U/sketch-board-editor.tsx`。

**Interfaces:** `ReframeFields(view:ModelNodeCardView)` 使用 Task 3 場景；`onApply(camera:CameraV1):void` 寫入節點 toolParams；`onGenerate(camera:CameraV1,png:Blob):Promise<void>` 由 Task 5 提供，缺少時停用。

- [ ] 寫 `editor safety`：`assert.match(html,/Edit Camera/); assert.equal(generateEnabled,false)`（缺圖或失去 context）；模擬失敗及取消 `assert.deepEqual(saved,previous); assert.equal(charges,0)`。
- [ ] 跑 `npx tsx --test src/app/app/canvas/nodes/reframe-fields.test.tsx`，預期新元件不存在。
- [ ] 卡片只顯示預覽，開啟才載入引擎。拖曳環繞、Shift 平移、滾輪推拉、點擊 pivot，提供等價鍵盤控制及 Task 3 全部參數和預設。隔離 Canvas 手勢，關閉時釋放資源。Apply 保存、Cancel 丟棄、Export View 下載無 UI PNG 並顯示實際尺寸。讀圖或 WebGL 失敗保留設定並阻止提交。
- [ ] 重跑測試；`npm run dev` 用合成雙層圖檢查重開、切換預設、匯出像素與比例、WebGL context 遺失及重複開關不累積實例，不發生成請求。
- [ ] 提交 `feat: 加入重新取景編輯器和免費匯出`。

### Task 5：快照、確認與 AI 成品

**Files:** 修改 `U/reframe-fields.tsx`、`src/presentation/actions/canvas.ts`、`C/core/{depth-reframe,tool-constraints,model-restrictions}.ts`、`C/catalog/pricing.ts`、`C/execution/jobs/{submit,prepare-quote,submission}.ts`、`C/execution/executor.test.ts`、兩份模型文件。新增 `C/use-cases/reframe-quote.ts`、同名 `.test.ts`。

**Interfaces:** `prepareReframeRun(node:CanvasNode,inputs:ResolvedCanvasInputs,catalog:readonly CanvasModelSpec[]):StyleTransferRun` 仿 `C/core/sketch-to-image.ts`。Server Action `quoteReframe(input:{canvasId:string;nodeId:string;camera:CameraV1;snapshotUrl:string}):Promise<{quoteId:string;costUsd:number}>`；`confirmReframe(quoteId:string):Promise<{jobId:string}>`，使用既有登入身分與任務授權。

- [ ] 寫 `snapshot before charge`：`assert.deepEqual(refImages,[view,original,character,outfit]); assert.ok(!refImages.includes(depth))`；錯誤授權、快照過期、模型不支援比例或張數、取消報價 `assert.equal(debits,0); assert.deepEqual(saved,previous)`。並行確認 `assert.equal(debits,1); assert.equal(jobs,1)`；失敗 `assert.equal(refunds,1); assert.equal(output,previousOutput)`。
- [ ] 跑 `npx tsx --test src/service/canvas/{use-cases/reframe-quote,execution/executor}.test.ts`，預期新流程失敗。
- [ ] Generate 固定當前機位 PNG，以 Canvas 上傳機制保存；伺服器驗證快照所有權、格式、尺寸和參數範圍。綁定使用者、畫布、節點、所有來源版本、快照、機位、模型、提示、解析度與完整報價。取消保留本地草稿；確認時重新比對並原子消耗報價，隨任務保存機位，禁止 Assistant、背景流程或直接提交繞過確認。
- [ ] 新增 `C/core/reframe-prompt.test.ts`：以 mock 最終送出內容檢查只有原圖、有人物、只有服裝、人物加服裝、無人場景。檢查 `assert.deepEqual(roles,['view','original','character','outfit'])`，只有服裝時圖 3 是服裝，無資產時 `assert.doesNotMatch(prompt,/圖\s*[34]/)`。逐項核對規格第五步的機位、四肢、景別、身份、服飾、不加人、地面接觸、背景與修補限制；自訂光影質感不改機位。先執行 `npx tsx --test src/service/canvas/core/reframe-prompt.test.ts` 確認失敗，實作後重跑。
- [ ] 新增 `C/core/reframe-prompt.ts` 的 `buildReframePrompt(roles:readonly ('view'|'original'|'character'|'outfit')[], userPrompt:string):string`。依設計文件第五步原文建立條件式模板；用最終有序素材清單同時產生圖片與編號，保留人物、服裝來源標記，避免通用提示重複插圖或改號。文字只控制場景、光影、質感，無角色資產時取原圖身份，不虛構人物。
- [ ] 沿用 Sketch 轉派與既有模型計價。無支援比例時禁用生成但允許匯出。歷史保留快照，失敗不覆蓋成品。
- [ ] 重跑上述測試與 Tasks 1–4；執行 `npx tsc --noEmit`、`npm run lint`，確認沒有新增錯誤。瀏覽器 mock 走取消、衝突、成功及退款，確認預覽不扣費，只有 AI 成品流向下游。同步實際模型及後處理文件。
- [ ] 提交 `feat: 確認取景快照後生成 AI 成品`。
