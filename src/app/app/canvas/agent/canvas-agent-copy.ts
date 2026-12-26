// UI strings and op summaries for the canvas agent dock (zh / en, like the rest of /app/canvas).

import type { CanvasAgentLanguage, CanvasAgentOp } from "@/model/canvas-agent";
import type { LocaleId } from "@/util/i18n/locales";

export type CanvasAgentCopy = ReturnType<typeof canvasAgentCopy>;

export function canvasAgentCopy(isZh: boolean) {
  return isZh
    ? {
        title: "Scro 畫布助手",
        freeChat: "免費與 Scro AI 對話",
        subtitle: "告訴我想做什麼，我會幫你搭好工作流程。付費生成前會先請你確認。",
        start: "點選即可送出，開始建立工作流程",
        language: "對話語言",
        clear: "清除對話",
        clearConfirm: "確定要清除這個畫布的對話紀錄嗎？",
        clearHint: "只會清除助手對話，畫布上的節點會保留。",
        clearAction: "清除",
        clearing: "清除中…",
        clearError: "暫時無法清除對話，請再試一次。",
        cancel: "取消",
        collapse: "收合",
        expand: "展開",
        hide: "隱藏助手",
        show: "顯示助手",
        moveRight: "移到右側",
        moveBottom: "移到底部",
        placeholder: "詢問助手，或輸入 @ 引用節點…",
        mention: "引用節點",
        stop: "停止回覆",
        shortcuts: "Enter 送出，Shift+Enter 換行",
        agentHint: "直接編輯畫布",
        starters: {
          image: ["將這張圖片做成 5 秒的推鏡短片", "以這張圖為參考，設計三個不同角度的畫面"],
          video: ["分析這段影片的開場和節奏", "為這段影片設計下一個鏡頭"],
          multiple: ["解釋這些節點之間的關係", "將這些節點整理成一個群組"],
          canvas: ["解釋目前的節點流程", "檢查流程還缺少哪些連接"],
        },
        send: "送出",
        addAttachment: "加入圖片或 PDF",
        removeAttachment: "移除附件",
        dropAttachment: "放開以加入圖片或 PDF",
        unsupportedAttachment: "只可以加入 PNG、JPEG、WebP 圖片或 PDF；檔案類型須與副檔名一致",
        attachmentLimit: "圖片與 PDF 合計最多 4 個附件",
        attachmentFailed: "附件上傳或送出失敗，請再試一次",
        emptyAttachment: "附件內容不可為空，且檔案大小須有效",
        pdfTooLarge: "PDF 檔案不可超過 10 MB",
        imageTooLarge: "圖片不可超過 15 MB",
        thinking: "正在規劃節點…",
        applying: "正在畫上畫布…",
        undo: "復原",
        undone: "已復原",
        retry: "重試",
        error: "助手暫時無法回覆，請再試一次。",
        skipped: (n: number) => `${n} 個步驟因畫布已變動而略過`,
        pickOne: "選一個",
        pickMany: "可多選",
        otherPlaceholder: "補充說明或其他答案（選填）",
        submitAnswer: "送出答案",
        answered: "已回答",
        answerText: (labels: string[], extra: string) =>
          [labels.length > 0 ? `我選：${labels.join("、")}` : "", extra ? `補充：${extra}` : ""]
            .filter(Boolean)
            .join("\n"),
        suggestions: [
          "幫我做一支 15 秒的 Instagram Reel，主題是早晨沖咖啡",
          "把產品照變成影片廣告，預留一個節點讓我上傳照片",
          "做一支有旁白的解說影片，介紹太陽能板如何發電",
        ],
      }
    : {
        title: "Scro Canvas Assistant",
        freeChat: "Chat with Scro AI for free",
        subtitle: "Tell me what you want to make. I’ll build the workflow and ask before running anything that costs credits.",
        start: "Click to send a prompt and build a workflow",
        language: "Chat language",
        clear: "Clear chat",
        clearConfirm: "Clear this canvas's chat history?",
        clearHint: "This only clears the assistant chat. Nodes on the canvas stay.",
        clearAction: "Clear",
        clearing: "Clearing…",
        clearError: "Could not clear the chat. Please try again.",
        cancel: "Cancel",
        collapse: "Collapse",
        expand: "Expand",
        hide: "Hide assistant",
        show: "Show assistant",
        moveRight: "Move to the right",
        moveBottom: "Move to the bottom",
        placeholder: "Ask anything or type @ for nodes…",
        mention: "Mention a node",
        stop: "Stop response",
        shortcuts: "Enter to send, Shift+Enter for a new line",
        agentHint: "Edit the canvas directly",
        starters: {
          image: ["Turn this image into a 5-second push-in shot", "Design three new camera angles using this image"],
          video: ["Analyze the opening and pacing of this video", "Plan the next shot for this video"],
          multiple: ["Explain how these nodes relate", "Organize these nodes into a group"],
          canvas: ["Explain the current workflow", "Check for missing connections"],
        },
        send: "Send",
        addAttachment: "Add images or PDFs",
        removeAttachment: "Remove attachment",
        dropAttachment: "Drop images or PDFs",
        unsupportedAttachment: "Only PNG, JPEG, WebP images, or PDFs; file types must match their extensions.",
        attachmentLimit: "Up to 4 images and PDFs combined",
        attachmentFailed: "Could not upload or send the attachments. Please try again.",
        emptyAttachment: "Attachments must be nonempty and have a valid file size.",
        pdfTooLarge: "PDF files must be 10 MB or smaller.",
        imageTooLarge: "Images must be 15 MB or smaller.",
        thinking: "Planning nodes…",
        applying: "Drawing on the canvas…",
        undo: "Undo",
        undone: "Undone",
        retry: "Retry",
        error: "The assistant could not answer. Please try again.",
        skipped: (n: number) => `${n} step(s) skipped because the canvas changed`,
        pickOne: "Pick one",
        pickMany: "Pick any",
        otherPlaceholder: "Add details or another answer (optional)",
        submitAnswer: "Send answer",
        answered: "Answered",
        answerText: (labels: string[], extra: string) =>
          [labels.length > 0 ? `My choice: ${labels.join(", ")}` : "", extra ? `More: ${extra}` : ""]
            .filter(Boolean)
            .join("\n"),
        suggestions: [
          "Build a 15-second Instagram Reel about a morning coffee ritual",
          "Turn a product photo into a video ad. Add an upload node for my photo.",
          "Build a narrated explainer about how solar panels work",
        ],
      };
}

// Picks the chat language that matches the site locale.
export function defaultCanvasAgentLanguage(locale: LocaleId): CanvasAgentLanguage {
  if (locale === "zh-Hant" || locale === "zh-Hans" || locale === "en" || locale === "ja" || locale === "ko") {
    return locale;
  }
  return "en";
}

// Short chips such as "+3 nodes · 2 links" under an assistant reply.
export function summarizeCanvasAgentOps(ops: readonly CanvasAgentOp[], isZh: boolean): string[] {
  const count = (kind: CanvasAgentOp["kind"]) => ops.filter((op) => op.kind === kind).length;
  const added = count("add_node");
  const updated = count("update_node");
  const removed = count("remove_node");
  const linked = count("add_edge");
  const unlinked = count("remove_edge");
  const chips: string[] = [];
  if (added) chips.push(isZh ? `新增 ${added} 個節點` : `+${added} node${added > 1 ? "s" : ""}`);
  if (linked) chips.push(isZh ? `連接 ${linked} 條線` : `+${linked} link${linked > 1 ? "s" : ""}`);
  if (updated) chips.push(isZh ? `修改 ${updated} 處` : `${updated} edit${updated > 1 ? "s" : ""}`);
  if (removed) chips.push(isZh ? `刪除 ${removed} 個節點` : `−${removed} node${removed > 1 ? "s" : ""}`);
  if (unlinked) chips.push(isZh ? `移除 ${unlinked} 條線` : `−${unlinked} link${unlinked > 1 ? "s" : ""}`);
  if (count("move_node")) chips.push(isZh ? "整理排版" : "Tidied layout");
  const grouped = count("add_group");
  if (grouped) chips.push(isZh ? `新增 ${grouped} 個群組` : `+${grouped} group${grouped > 1 ? "s" : ""}`);
  if (count("update_group")) chips.push(isZh ? "更新群組" : "Updated group");
  const ungrouped = count("remove_group");
  if (ungrouped) chips.push(isZh ? `移除 ${ungrouped} 個群組` : `−${ungrouped} group${ungrouped > 1 ? "s" : ""}`);
  return chips;
}
