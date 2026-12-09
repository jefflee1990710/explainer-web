// PDF uploads stay in an owned Blob folder; only bounded, verified bytes reach the model.
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import type { CanvasAgentModelMessage } from "./chat-images";

export type CanvasAgentDocument = { url: string; name: string };
export const CANVAS_AGENT_MAX_ATTACHMENTS = 4;
export const CANVAS_AGENT_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const CANVAS_AGENT_DOCUMENT_TIMEOUT_MS = 15_000;

export function acceptedCanvasAgentDocumentUrl(url: string, userId: string): boolean {
  if (!userId || /[\\/]/.test(userId)) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      (parsed.port && parsed.port !== "443") || parsed.search || parsed.hash) return false;
    if (parsed.hostname !== "blob.vercel-storage.com" && !parsed.hostname.endsWith(".blob.vercel-storage.com")) return false;
    const prefix = `/canvas/agent-documents/${userId}/`;
    // Match the exact signed path, without encoded separators or traversal.
    return parsed.pathname.startsWith(prefix) &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i.test(parsed.pathname.slice(prefix.length)) &&
      !url.includes("%") && !url.includes("\\") && !url.includes("/../");
  } catch { return false; }
}

export function parseCanvasAgentDocuments(raw: unknown, userId: string, imageCount = 0):
  { ok: true; documents: CanvasAgentDocument[] } | { ok: false; error: string } {
  if (raw === undefined) raw = [];
  if (!Array.isArray(raw) || raw.length + imageCount > CANVAS_AGENT_MAX_ATTACHMENTS)
    return { ok: false, error: "At most 4 image and PDF attachments" };
  const documents: CanvasAgentDocument[] = [];
  for (const item of raw) {
    if (!item || typeof item.url !== "string" || !acceptedCanvasAgentDocumentUrl(item.url, userId) ||
      typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(item.name))
      return { ok: false, error: "PDF attachment is not allowed" };
    documents.push({ url: item.url, name: item.name.trim() });
  }
  return { ok: true, documents };
}

export async function prepareCanvasAgentDocumentUpload(userId: string, input: { fileName: string; size: number }, deps?: {
  randomId?: () => string;
  readWriteToken?: string;
  mintToken?: typeof generateClientTokenFromReadWriteToken;
}) {
  if (!userId || /[\\/]/.test(userId) || typeof input.fileName !== "string" || !/\.pdf$/i.test(input.fileName) ||
    input.fileName.length > 255 || /[\x00-\x1f\x7f/\\]/.test(input.fileName) ||
    !Number.isSafeInteger(input.size) || input.size <= 0 || input.size > CANVAS_AGENT_DOCUMENT_MAX_BYTES)
    return { ok: false as const, error: "Please upload a PDF of at most 10 MB" };
  const token = deps?.readWriteToken ?? process.env.BLOB_READ_WRITE_TOKEN;
  if (!token && !deps?.mintToken) return { ok: false as const, error: "尚未設定 Vercel Blob" };
  const pathname = `canvas/agent-documents/${userId}/${deps?.randomId?.() ?? crypto.randomUUID()}.pdf`;
  try {
    const clientToken = await (deps?.mintToken ?? generateClientTokenFromReadWriteToken)({
      token, pathname, maximumSizeInBytes: CANVAS_AGENT_DOCUMENT_MAX_BYTES,
      allowedContentTypes: ["application/pdf"], validUntil: Date.now() + 15 * 60 * 1000,
      addRandomSuffix: false,
    });
    return { ok: true as const, token: clientToken, pathname, contentType: "application/pdf" as const, fileName: input.fileName };
  } catch {
    return { ok: false as const, error: "上傳失敗，請再試一次" };
  }
}

export async function fetchCanvasAgentDocument(document: CanvasAgentDocument, userId: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  if (!acceptedCanvasAgentDocumentUrl(document.url, userId)) throw new Error("PDF URL is not allowed");
  const response = await fetcher(document.url, { redirect: "error", signal: AbortSignal.timeout(CANVAS_AGENT_DOCUMENT_TIMEOUT_MS) });
  if (!response.ok || !response.body) throw new Error("Could not download PDF");
  const reader = response.body.getReader();
  let complete = false;
  try {
    const length = response.headers.get("content-length");
    if (length && (!/^\d+$/.test(length) || Number(length) > CANVAS_AGENT_DOCUMENT_MAX_BYTES)) throw new Error("PDF exceeds 10 MB");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > CANVAS_AGENT_DOCUMENT_MAX_BYTES) throw new Error("PDF exceeds 10 MB");
      chunks.push(result.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Invalid PDF signature");
    complete = true;
    return bytes;
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// Only the newest document-bearing user turn contributes bytes; older turns keep metadata.
export async function addCanvasAgentDocumentMessages(input: {
  messages: CanvasAgentModelMessage[];
  history: readonly { role: "user" | "assistant"; documents?: readonly CanvasAgentDocument[] }[];
  documents?: readonly CanvasAgentDocument[];
  userId: string;
  fetch?: typeof fetch;
}): Promise<CanvasAgentModelMessage[]> {
  const turns = [...input.history, { role: "user" as const, documents: input.documents }];
  const active = turns.findLastIndex(turn => turn.role === "user" && Boolean(turn.documents?.length));
  const messages = [...input.messages];
  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index];
    if (turn.role !== "user" || !turn.documents?.length) continue;
    const checked = parseCanvasAgentDocuments(turn.documents, input.userId);
    if (!checked.ok) throw new Error(checked.error);
    const content = messages[index].content;
    const parts = typeof content === "string" ? [{ type: "text" as const, text: content || "Read the attached PDF and help with the canvas." }] : [...content];
    parts.push({ type: "text", text: `[${index === active ? "Attached" : "Earlier attached"} PDF documents: ${JSON.stringify(checked.documents)}]` });
    if (index === active) {
      for (const document of checked.documents) parts.push({ type: "file", data: await fetchCanvasAgentDocument(document, input.userId, input.fetch), mediaType: "application/pdf", filename: document.name });
    }
    messages[index] = { role: "user", content: parts };
  }
  return messages;
}
