import * as Y from "yjs";

const MAX_UPDATE_BYTES = 262_144;
const MAX_STATE_BYTES = 1_048_576;
const MAX_TEXT_LENGTH = 100_000;

export function createTextState(value: string): Uint8Array {
  if (value.length > MAX_TEXT_LENGTH) throw new Error("Prompt too large");
  const doc = new Y.Doc();
  try {
    doc.getText("text").insert(0, value);
    return Y.encodeStateAsUpdate(doc);
  } finally { doc.destroy(); }
}

export function mergeTextState(state: Uint8Array, update: Uint8Array): { state: Uint8Array; value: string } {
  if (state.byteLength > MAX_STATE_BYTES || update.byteLength > MAX_UPDATE_BYTES) throw new Error("Text update too large");
  const doc = new Y.Doc();
  try {
    const text = doc.getText("text");
    Y.applyUpdate(doc, state);
    Y.applyUpdate(doc, update);
    if ([...doc.share.keys()].some((key) => key !== "text")) throw new Error("Unexpected document root");
    const delta = text.toDelta();
    if (delta.some((item: { insert?: unknown; attributes?: unknown }) => typeof item.insert !== "string" || item.attributes)) throw new Error("Plain text required");
    const value = text.toString();
    const next = Y.encodeStateAsUpdate(doc);
    if (value.length > MAX_TEXT_LENGTH || next.byteLength > MAX_STATE_BYTES) throw new Error("Prompt too large");
    return { state: next, value };
  } finally { doc.destroy(); }
}
