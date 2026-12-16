"use client";

// Text box + send button for the canvas agent. Enter sends, Shift+Enter adds a line.
// Images and PDFs can be picked with the add button or dropped onto the box.

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { ArrowUp, AtSign, Plus, Square, X } from "lucide-react";
import { put } from "@vercel/blob/client";
import { prepareCanvasAgentDocumentUploadAction } from "@/presentation/actions/canvas-agent";
import { checkAgentAttachment, MAX_AGENT_ATTACHMENTS } from "./canvas-agent-attachment-rules";
import { CanvasAgentDocumentAttachment } from "./canvas-agent-document-attachment";
import { uploadCanvasMediaFile } from "@/app/app/canvas/workspace/upload-canvas-media";
import { Spinner } from "@/presentation/components/spinner";
import { CanvasReferenceInput } from "./canvas-reference-input";
import type { CanvasGroup, CanvasNode } from "@/model/canvas";
import type { CanvasAgentCopy } from "@/app/app/canvas/agent/canvas-agent-copy";

import { CANVAS_AGENT_MESSAGE_MAX as MESSAGE_MAX } from "@/service/canvas-agent/context-block";

export type CanvasAgentComposerMode = "ask" | "plan" | "agent";
export type CanvasAgentDraft = {
  text: string;
  seq: number;
  imageUrls?: string[];
  documents?: { url: string; name: string }[];
};
type Attachment = {
  id: string;
  kind: "image" | "document";
  previewUrl?: string;
} & ({ file: File } | { url: string; name: string });

function releasePreviews(items: readonly Attachment[]) {
  for (const item of items) {
    if ("file" in item && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }
}

export function CanvasAgentComposer({
  mode,
  onMode,
  context,
  onStop,
  draft,
  editingFailed = false,
  onCancelEdit,
  onDirtyChange,
  onDraftAccepted,
  copy,
  busy,
  clearing = false,
  onSend,
  insert,
  nodes,
  groups,
  isZh,
}: {
  mode: CanvasAgentComposerMode;
  onMode: (mode: CanvasAgentComposerMode) => void;
  context?: ReactNode;
  onStop?: () => void;
  draft?: CanvasAgentDraft | null;
  editingFailed?: boolean;
  onCancelEdit?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onDraftAccepted?: (seq: number) => void;
  insert?: { reference: string; seq: number } | null;
  nodes: readonly CanvasNode[];
  groups: readonly CanvasGroup[];
  isZh: boolean;
  copy: CanvasAgentCopy;
  busy: boolean;
  clearing?: boolean;
  onSend: (
    text: string,
    imageUrls: string[],
    documents: { url: string; name: string }[],
  ) => void | boolean | Promise<void | boolean>;
}) {
  const consumed = useRef<number | null>(null);
  const [focusSeq, setFocusSeq] = useState<number>();
  const [mentionSeq, setMentionSeq] = useState(0);
  const textRef = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const sendingRef = useRef(false);
  const attachmentsRef = useRef<Attachment[]>([]);
  const uploadedUrlsRef = useRef(new Map<string, string>());
  // Preserve local Files, their preview URLs and any partial uploads across a failed-turn edit.
  const suspended = useRef<{ text: string; files: Attachment[]; uploads: Map<string, string> } | null>(null);
  const [input, setInputState] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState("");

  const setInput = (next: string) => {
    textRef.current = next;
    setInputState(next);
    setLocalError("");
  };
  const waiting = clearing || uploading;
  const dirty = uploading || editingFailed || input.length > 0 || attachments.length > 0;
  const reportDirty = useEffectEvent((value: boolean) => onDirtyChange?.(value));
  useEffect(() => {
    reportDirty(dirty);
  }, [dirty]);
  const sendLabel = editingFailed
    ? isZh
      ? "重試已編輯的訊息"
      : "Retry edited message"
    : busy
      ? isZh
        ? "加入待送出佇列"
        : "Add to queue"
      : copy.send;
  const canSend = !waiting && (input.trim().length > 0 || attachments.length > 0);

  const restoreDraft = useEffectEvent((draft: CanvasAgentDraft) => {
    consumed.current = draft.seq;
    // A starter or history edit is an explicit replacement, never an implicit send.
    const previous = attachmentsRef.current;
    const restored: Attachment[] = [
      ...(draft.imageUrls ?? []).map((url, index) => ({
        id: `image-${index}`,
        kind: "image" as const,
        url,
        name: "",
        previewUrl: url,
      })),
      ...(draft.documents ?? []).map((doc, index) => ({ ...doc, id: `doc-${index}`, kind: "document" as const })),
    ];
    if (draft.text.length > MESSAGE_MAX || restored.length > MAX_AGENT_ATTACHMENTS) {
      setLocalError(
        restored.length > MAX_AGENT_ATTACHMENTS
          ? copy.attachmentLimit
          : isZh
            ? "草稿超過字數上限"
            : "Draft exceeds the message limit",
      );
      return;
    }
    if (
      (textRef.current || previous.length) &&
      !window.confirm(isZh ? "要取代尚未送出的文字和附件嗎？" : "Replace your unsent text and attachments?")
    )
      return;
    if (!suspended.current) {
      suspended.current = { text: textRef.current, files: previous, uploads: uploadedUrlsRef.current };
    } else {
      releasePreviews(previous);
    }
    uploadedUrlsRef.current = new Map();
    attachmentsRef.current = restored;
    setAttachments(restored);
    setInput(draft.text);
    setFocusSeq(draft.seq);
    onDraftAccepted?.(draft.seq);
  });
  useEffect(() => {
    if (draft && !waiting && consumed.current !== draft.seq) restoreDraft(draft);
  }, [draft, waiting]);

  // The parent opts into edit mode synchronously in onDraftAccepted. Ordinary starters replace permanently.
  useEffect(() => {
    if (focusSeq !== undefined && !editingFailed && !sendingRef.current && suspended.current && focusSeq === consumed.current) {
      releasePreviews(suspended.current.files);
      suspended.current = null;
    }
  }, [focusSeq, editingFailed]);

  function finishEdit() {
    const saved = suspended.current;
    suspended.current = null;
    releasePreviews(attachmentsRef.current);
    uploadedUrlsRef.current = saved?.uploads ?? new Map();
    attachmentsRef.current = saved?.files ?? [];
    setAttachments(attachmentsRef.current);
    setInput(saved?.text ?? "");
  }

  useEffect(() => {
    return () => {
      if (suspended.current) releasePreviews(suspended.current.files);
      releasePreviews(attachmentsRef.current);
    };
  }, []);

  function addFiles(list: FileList | readonly File[]) {
    if (waiting || sendingRef.current) return;
    const room = Math.max(0, MAX_AGENT_ATTACHMENTS - attachmentsRef.current.length);
    const accepted: Attachment[] = [];
    const errors = new Set<string>();
    for (const original of list) {
      const checked = checkAgentAttachment(original);
      if (!checked.ok) {
        errors.add(copy[checked.error]);
        continue;
      }
      if (accepted.length >= room) {
        errors.add(copy.attachmentLimit);
        continue;
      }
      const file =
        original.type === checked.contentType
          ? original
          : new File([original], original.name, {
              type: checked.contentType,
              lastModified: original.lastModified,
            });
      accepted.push({
        id: crypto.randomUUID(),
        file,
        kind: checked.kind,
        previewUrl: checked.kind === "image" ? URL.createObjectURL(file) : undefined,
      });
    }
    // Keep valid attachments, but never silently discard unsupported files in mixed drops.
    setLocalError([...errors].join(" "));
    if (accepted.length === 0) return;
    const next = [...attachmentsRef.current, ...accepted];
    attachmentsRef.current = next;
    setAttachments(next);
  }

  function removeAttachment(id: string) {
    const hit = attachmentsRef.current.find((item) => item.id === id);
    if (hit) releasePreviews([hit]);
    uploadedUrlsRef.current.delete(id);
    const next = attachmentsRef.current.filter((item) => item.id !== id);
    attachmentsRef.current = next;
    setAttachments(next);
    setLocalError("");
  }

  async function submit() {
    const text = textRef.current.trim();
    const files = attachmentsRef.current;
    if (sendingRef.current || waiting || (!text && files.length === 0)) return;
    setLocalError("");
    sendingRef.current = true;
    setUploading(true);
    try {
      const urls: string[] = [];
      const documents: { url: string; name: string }[] = [];
      for (const item of files) {
        // History attachments already have durable URLs.
        if ("url" in item) {
          if (item.kind === "document") documents.push({ url: item.url, name: item.name });
          else urls.push(item.url);
          continue;
        }
        const checked = checkAgentAttachment(item.file);
        if (!checked.ok) {
          setLocalError(copy[checked.error]);
          return;
        }
        // Reuse completed uploads if another attachment fails and the user retries.
        let uploadedUrl = uploadedUrlsRef.current.get(item.id);
        if (!uploadedUrl) {
          if (item.kind === "document") {
            const prepared = await prepareCanvasAgentDocumentUploadAction({
              fileName: item.file.name,
              size: item.file.size,
            });
            if (!prepared.ok) {
              setLocalError(prepared.error);
              return;
            }
            const blob = await put(prepared.pathname, item.file, {
              access: "public",
              token: prepared.token,
              contentType: "application/pdf",
            });
            uploadedUrl = blob.url;
          } else {
            const res = await uploadCanvasMediaFile(item.file);
            if (!res.ok) {
              setLocalError(res.error);
              return;
            }
            if (res.mediaKind !== "image") {
              setLocalError(copy.unsupportedAttachment);
              return;
            }
            uploadedUrl = res.url;
          }
        }
        uploadedUrlsRef.current.set(item.id, uploadedUrl);
        if (item.kind === "document") documents.push({ url: uploadedUrl, name: item.file.name });
        else urls.push(uploadedUrl);
      }
      if ((await onSend(text, urls, documents)) === false) return;
      finishEdit();
    } catch {
      setLocalError(copy.attachmentFailed);
    } finally {
      sendingRef.current = false;
      setUploading(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onDragEnter={(event) => {
        if (!Array.from(event.dataTransfer.types).includes("Files")) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!Array.from(event.dataTransfer.types).includes("Files")) return;
        event.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        addFiles(event.dataTransfer.files);
      }}
      className={`mx-2.5 mb-2.5 mt-1 flex shrink-0 flex-col gap-1 rounded-2xl border border-white/12 bg-[#0b0e14] p-2 focus-within:border-[#c6f24b]/60 ${
        dragging ? "bg-[#c6f24b]/8 ring-1 ring-inset ring-[#c6f24b]/70" : ""
      }`}
    >
      {context}
      {dragging ? <p className="text-center text-[12px] text-[#c6f24b]">{copy.dropAttachment}</p> : null}
      {attachments.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {attachments.map((item) =>
            item.kind === "document" ? (
              <CanvasAgentDocumentAttachment
                key={item.id}
                name={"file" in item ? item.file.name : item.name}
                removeLabel={copy.removeAttachment}
                disabled={waiting}
                onRemove={() => removeAttachment(item.id)}
              />
            ) : (
              <span key={item.id} className="relative h-14 w-14">
                {/* eslint-disable-next-line @next/next/no-img-element -- preview of local or restored attachment */}
                <img src={item.previewUrl} alt="" className="h-14 w-14 rounded-lg object-cover" />
                <button
                  type="button"
                  aria-label={copy.removeAttachment}
                  title={copy.removeAttachment}
                  disabled={waiting}
                  onClick={() => removeAttachment(item.id)}
                  className="absolute -right-1 -top-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[#11141b] text-white ring-1 ring-white/30 disabled:opacity-40"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ),
          )}
        </div>
      ) : null}
      {editingFailed ? (
        <div className="flex items-center justify-between gap-2 text-xs text-amber-200">
          <span>{isZh ? "編輯失敗訊息" : "Editing failed message"}</span>
          <button
            type="button"
            disabled={waiting}
            className="cursor-pointer rounded px-2 py-1 hover:bg-white/10 disabled:opacity-40"
            onClick={() => {
              finishEdit();
              onCancelEdit?.();
            }}
          >
            {copy.cancel}
          </button>
        </div>
      ) : busy ? (
        <p className="text-[11px] text-white/50">
          {isZh ? "可繼續輸入；送出後依序處理。" : "Keep typing; new messages will be processed in order."}
        </p>
      ) : null}
      {localError ? (
        <p role="alert" className="text-[12px] leading-4 text-rose-300">
          {localError}
        </p>
      ) : null}
      <CanvasReferenceInput
        nodes={nodes}
        groups={groups}
        insert={insert}
        onOverflow={() =>
          setLocalError(isZh ? "草稿空間不足，無法加入節點。" : "Not enough space to add the node.")
        }
        rows={2}
        integrated
        mentionLabel={copy.mention}
        mentionSeq={mentionSeq}
        focusSeq={focusSeq}
        title={copy.shortcuts}
        maxLength={MESSAGE_MAX}
        value={input}
        disabled={waiting}
        aria-label={copy.placeholder}
        placeholder={copy.placeholder}
        onValue={setInput}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          aria-label={copy.addAttachment}
          title={attachments.length >= MAX_AGENT_ATTACHMENTS ? copy.attachmentLimit : copy.addAttachment}
          disabled={waiting || attachments.length >= MAX_AGENT_ATTACHMENTS}
          onClick={() => fileRef.current?.click()}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf"
          multiple
          className="hidden"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          title={copy.mention}
          aria-label={copy.mention}
          disabled={waiting || !nodes.length}
          onClick={() => setMentionSeq((seq) => seq + 1)}
          className="grid size-8 cursor-pointer place-items-center rounded-lg text-white/80 hover:bg-white/10 disabled:opacity-40"
        >
          <AtSign className="size-4" />
        </button>
        <div className="mr-auto flex rounded-lg bg-white/5 p-0.5">
          {(["ask", "plan", "agent"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              disabled={waiting}
              title={copy.modes[item]}
              onClick={() => onMode(item)}
              className="cursor-pointer rounded-md px-1.5 py-1 text-[11px] font-medium text-white/55 hover:text-white aria-pressed:bg-white/10 aria-pressed:text-[#c6f24b]"
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        {busy && onStop && (
          <button
            type="button"
            onClick={onStop}
            aria-label={copy.stop}
            title={copy.stop}
            className="grid size-8 cursor-pointer place-items-center rounded-full border border-white/20 text-white hover:bg-white/10"
          >
            <Square className="size-3 fill-current" />
          </button>
        )}
        <button
          type="submit"
          disabled={!canSend}
          aria-label={sendLabel}
          title={`${sendLabel} · ${copy.shortcuts}`}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-[#c6f24b] text-[#11141b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {waiting ? <Spinner className="h-3.5 w-3.5" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </div>
    </form>
  );
}
