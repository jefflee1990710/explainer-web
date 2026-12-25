---
id: "657ddf1a-5cea-4ed8-a098-c37c270392e0"
name: "提交全部變更並同步部署 Vercel 與 CPU worker"
description: "審查、測試、提交並推送目前 Scro 分支的全部安全變更；推送後同時監看同一 SHA 的 Vercel 部署與更新 AWS CPU worker，核對兩邊版本及健康狀態。僅在使用者明確執行時啟動。"
scope: project
inputs: []
---

# 執行契約

由目前對話主代理執行。儲存或編輯本 harness 不代表啟動部署；使用者明確要求執行才授權一般 commit、push 及本文件所述 CPU worker 更新。可使用環境已授權的 Shell、Git、GitHub CLI、Vercel CLI、AWS CLI。不可強制推送、重寫歷史、清除使用者變更、輸出或提交機密。不得呼叫付費生成 API（特別是 Higgsfield）來驗證部署。

## 1. 檢查與測試

- 從目前工作區重新驗證 Scro 儲存庫根目錄、分支、HEAD、既有 upstream 及遠端 SHA。拒絕 detached HEAD、衝突、未完成合併、分支分歧或無法核實的遠端。
- 保存初始 `git status`；審查所有 staged、unstaged、untracked 變更，以及 upstream 以後的全部提交。保留現有變更；不強制加入 ignored 檔案。
- 檢查機密、環境檔、資料庫匯出、異常二進位檔及大型產物。任何疑慮未解除即停止整個提交流程，不能偷偷排除問題檔案。
- 執行變更相關 unit tests、ESLint、TypeScript 及必要 worker tests。測試不得連到正式資料庫寫入或提交真實生成。記錄通過、失敗與跳過原因。
- 重新核對差異已穩定，沒有其他代理繼續寫入。

## 2. 提交並推送全部安全變更

- 主代理暫存全部已審查變更，讀回 staged diff，再以清楚的繁體中文訊息 commit。不建立空提交，不跳過 hooks。
- 正常推送目前分支至既有 upstream，包含先前未推送提交；不得推送其他分支或 tags。
- 讀回本機與遠端完整 SHA，必須相同。以此 SHA 作為本次唯一 release ID。若推送結果不明，先核實，不重複觸發部署。

## 3. 推送後同時啟動兩條部署分支

兩條分支必須在同一時間區間進行；不要等 Vercel 完成才開始 CPU 部署。可背景執行部署命令或將唯讀監看委派給代理。任何一邊失敗都要回報部分部署，不可當成整體成功。

### A. Vercel（優先沿用 Git 自動部署）

- 使用 `.vercel/project.json` 核對 `explainer-web` 專案及團隊。確認該分支的實際目標環境，不僅憑分支名稱猜測。
- 以 `vercel list explainer-web --meta githubCommitSha=<完整 SHA> --format json` 找到完全相同 Git SHA、repository、branch、project 與 environment 的部署。不得拿其他最新部署代替。
- 使用 `vercel inspect <deployment> --wait --timeout 20m` 等待；若尚無部署，合理間隔查詢，總時限 20 分鐘，不 busy-loop。
- 不重複手動部署已由 Git 觸發的同一提交。只有明確確認 Git integration 未建立部署，且使用者本次授權部署時，才考慮既有 Vercel 正式部署程序，並記錄原因。
- Ready 後核對 SHA、狀態、URL、production aliases。Error / Canceled 取得遮蔽後建置摘要。監看無權限與部署失敗必須分開描述。

### B. AWS CPU worker

- 既有目標：AWS profile `Jeff`、region `ap-southeast-1`、EC2 `i-089003c53dde14c6c`，SSM 管理，systemd `scro-sequence`，Docker image `scro-sequence:cpu-worker`。每次先透過 AWS 身分及 SSM 重新核實，不改用 default profile 猜測。
- 先唯讀檢查 systemd ExecStart、Dockerfile、目前容器 revision label、SSM Online、磁碟空間與 worker flags。不得輸出 `/etc/scro-sequence/environment` 的內容或完整 Docker Env。
- 僅部署已驗證推送的精確 SHA。沿用現有來源傳輸／建置流程；公開 repo 可下載 GitHub 精確 SHA archive，私人 repo 只能使用既有授權。不得上傳本機環境檔或 `.git`。
- 在獨立 release/build 目錄建置，不覆寫運行中來源。以現有 Dockerfile 為基礎；不可使用 `worker:deploy`（該腳本是 Vast GPU，不是本 CPU worker）。
- CPU Worker 的來源封包必須包含 `.cursor/skills/*/SKILL.md`（保留目錄結構）。沿用 `/opt/scro-sequence/Dockerfile` 的指南複製及非空檢查，切換前在候選映像執行 `docker run --rm --network none <image> ./node_modules/.bin/tsx --test src/service/canvas-agent/scene-tools.test.ts src/service/canvas/video-prompt-engine.test.ts`，失敗不得切換。
- Docker image 必須帶 `org.opencontainers.image.revision=<完整 SHA>`。先完成建置及無副作用的模型目錄／依賴檢查，再切換 production image tag；保留舊 image ID／rollback tag。
- 保留既有 environment 與 systemd 設定，要求 `WORKER_QUEUE_ENABLED=1`、`WORKER_CPU_ONLY=1`，禁止 `WORKER_SEQUENCE_ONLY`。不得啟用 GPU、Comfy 或提交測試生成。
- 透過 systemd 既有 240 秒 Docker stop／300 秒 service stop 契約優雅重啟，不 `kill -9` 運行中的工作。
- 核對 systemd active、容器 running、實際運行 image ID 與 revision 等於目標 SHA、正常 queue 啟動及新 heartbeat。只看 image tag 存在或 SSM 命令受理不算成功。
- 建置失敗不可中斷舊容器；切換後不健康，使用本次保存的舊 image 還原並重新核對健康，清楚回報 rollback。不得偷偷部署其他版本。

## 4. 繁體中文完成報告

列出檢查與測試、commit 訊息與 SHA、遠端 SHA、工作樹狀態；Vercel URL／狀態／正式 aliases；CPU instance／SSM command ID／image revision／健康證據。分別註明成功、失敗、rollback、逾時、未執行、無法驗證。只有兩邊均已核對同一 SHA 並健康，才回報部署完整成功。禁止輸出憑證、私人素材 URL 或個資。

```mentalok-graph
{
  "nodes": [
    { "id": "input", "label": "目前選取的 Scro 專案", "type": "input", "config": {} },
    { "id": "release", "label": "審查、測試並提交推送全部變更", "type": "agent", "config": { "prompt": "讀取目前工作區 .mentalok/harnesses/提交全部變更、推送全部提交並監看 Vercel/HARNESS.md 並嚴格遵守全部執行契約。驗證專案、審查全部變更與未推送提交，檢查機密，執行相關測試，安全 commit 並 push 既有 upstream。遠端與本機 SHA 相同後，以同一 SHA 同時啟動 Vercel 監看與 AWS CPU worker 部署，不要順序等待。可使用已授權的 Shell/Git/AWS/Vercel 工具；不得呼叫付費生成驗證。先建置再優雅重啟 CPU worker，保留 rollback image，驗證兩邊實際運行相同 SHA、aliases、worker flags 與心跳。依文件輸出繁體中文報告，失敗時不得宣稱成功。" } },
    { "id": "output", "label": "雙環境部署驗證報告", "type": "output", "config": {} }
  ],
  "edges": [
    { "source": "input", "sourcePort": "result", "target": "release", "targetPort": "input" },
    { "source": "release", "sourcePort": "result", "target": "output", "targetPort": "input" }
  ]
}
```
