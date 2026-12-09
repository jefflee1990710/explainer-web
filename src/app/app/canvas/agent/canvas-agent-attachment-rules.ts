// Pure checks shared by picker/drop handling; validate before requesting upload tokens.
export const MAX_AGENT_ATTACHMENTS = 4;
export const MAX_AGENT_PDF_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
};

export type AgentAttachmentCheck =
  | { ok: true; kind: "image" | "document"; contentType: string }
  | { ok: false; error: "unsupportedAttachment" | "emptyAttachment" | "pdfTooLarge" | "imageTooLarge" };

export function checkAgentAttachment(file: { name: string; type: string; size: number }): AgentAttachmentCheck {
  const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
  const expected = MIME_BY_EXTENSION[extension];
  const declared = file.type.trim().toLowerCase();
  // Empty/generic browser MIME may be inferred; an explicit conflicting MIME never is.
  if (!expected || (declared && declared !== "application/octet-stream" && declared !== expected)) {
    return { ok: false, error: "unsupportedAttachment" };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "emptyAttachment" };
  const kind = expected === "application/pdf" ? "document" : "image";
  if (file.size > (kind === "document" ? MAX_AGENT_PDF_BYTES : MAX_IMAGE_BYTES)) {
    return { ok: false, error: kind === "document" ? "pdfTooLarge" : "imageTooLarge" };
  }
  return { ok: true, kind, contentType: expected };
}
