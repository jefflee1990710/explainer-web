"use client";

// Text box + send button for the canvas agent. Enter sends, Shift+Enter adds a line.
// Images and PDFs can be picked with the add button or dropped onto the box.

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plus, X } from "lucide-react";
import { put } from "@vercel/blob/client";
import { prepareCanvasAgentDocumentUploadAction } from "@/presentation/actions/canvas-agent";
import { checkAgentAttachment, MAX_AGENT_ATTACHMENTS } from "./canvas-agent-attachment-rules";
import { CanvasAgentDocumentAttachment } from "./canvas-agent-document-attachment";
import { uploadCanvasMediaFile } from "@/app/app/canvas/workspace/upload-canvas-media";
import { Spinner } from "@/presentation/components/spinner";
import { CanvasReferenceInput } from "./canvas-reference-input";
import type { CanvasGroup, CanvasNode } from '@/model/canvas';
import type { CanvasAgentCopy } from "@/app/app/canvas/agent/canvas-agent-copy";

const MESSAGE_MAX = 2000;
type Attachment = {
  id: string;
  file: File;
  kind: "image" | "document";
  previewUrl?: string;
};

function releasePreviews(items: readonly Attachment[]) {
  for (const item of items) {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }
}

export function CanvasAgentComposer({
  copy,
  busy,
  clearing = false,
  onSend,
  insert,
  nodes,
  groups,
  isZh,
}: {
  insert?: { reference: string; seq: number } | null;
  nodes: readonly CanvasNode[];
  groups: readonly CanvasGroup[];
  isZh: boolean;
  copy: CanvasAgentCopy;
  busy: boolean;
  clearing?: boolean;
  onSend: (text: string, imageUrls: string[], documents: { url: string; name: string }[]) => void | Promise<void>;
}) {
  const textRef = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const sendingRef = useRef(false);
  const attachmentsRef = useRef<Attachment[]>([]);
  const uploadedUrlsRef = useRef(new Map<string, string>());
  const [input, setInputState] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState("");

  const setInput = (next: string) => {
    textRef.current = next;
    setInputState(next);
  };
  const waiting = clearing || uploading;
  const sendLabel = busy ? (isZh ? '加入待送出佇列' : 'Add to queue') : copy.send;
  const canSend = !waiting && (input.trim().length > 0 || attachments.length > 0);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => {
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
      const file = original.type === checked.contentType ? original : new File([original], original.name, {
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
        const checked = checkAgentAttachment(item.file);
        if (!checked.ok) {
          setLocalError(copy[checked.error]);
          return;
        }
        // Reuse completed uploads if another attachment fails and the user retries.
        let uploadedUrl = uploadedUrlsRef.current.get(item.id);
        if (!uploadedUrl) {
          if (item.kind === "document") {
            const prepared = await prepareCanvasAgentDocumentUploadAction({ fileName: item.file.name, size: item.file.size });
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
      await onSend(text, urls, documents);
      releasePreviews(files);
      uploadedUrlsRef.current.clear();
      attachmentsRef.current = [];
      setAttachments([]);
      setInput("");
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
      className={`flex shrink-0 flex-col gap-2 border-t border-white/8 p-2.5 ${
        dragging ? "bg-[#c6f24b]/8 ring-1 ring-inset ring-[#c6f24b]/70" : ""
      }`}
    >
      {dragging ? <p className="text-center text-[12px] text-[#c6f24b]">{copy.dropAttachment}</p> : null}
      {attachments.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {attachments.map((item) => item.kind === "document" ? (
            <CanvasAgentDocumentAttachment
              key={item.id}
              name={item.file.name}
              removeLabel={copy.removeAttachment}
              disabled={waiting}
              onRemove={() => removeAttachment(item.id)}
            />
          ) : (
            <span key={item.id} className="relative h-14 w-14">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview, not a remote asset */}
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
          ))}
        </div>
      ) : null}
      {busy ? <p className="text-[11px] text-white/50">{isZh ? '可繼續輸入；送出後依序處理。' : 'Keep typing; new messages will be processed in order.'}</p> : null}
      {localError ? (
        <p role="alert" className="text-[12px] leading-4 text-rose-300">
          {localError}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <button
          type="button"
          aria-label={copy.addAttachment}
          title={attachments.length >= MAX_AGENT_ATTACHMENTS ? copy.attachmentLimit : copy.addAttachment}
          disabled={waiting || attachments.length >= MAX_AGENT_ATTACHMENTS}
          onClick={() => fileRef.current?.click()}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-white/10 bg-white/5 text-white/80 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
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
        <CanvasReferenceInput
          nodes={nodes}
          groups={groups}
          insert={insert}
          onOverflow={() => setLocalError(isZh ? '草稿空間不足，無法加入節點。' : 'Not enough space to add the node.')}
          rows={4}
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
          className="border border-white/10 bg-[#0b0e14]"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label={sendLabel}
          title={sendLabel}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-[#c6f24b] text-[#11141b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {waiting ? <Spinner className="h-3.5 w-3.5" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </div>
    </form>
  );
}
