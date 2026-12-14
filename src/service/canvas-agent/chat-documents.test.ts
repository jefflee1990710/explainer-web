import assert from "node:assert/strict";
import test from "node:test";
import { generateText } from "ai";
import { ObjectId } from "mongodb";
import { serializeCanvasAgentMessage } from "./history";
import { canvasAgentModel } from "./model";
import { buildCanvasAgentModelMessages } from "./chat-images";
import { runCanvasAgentTurn } from "./loop";
import { sendCanvasAgentMessage } from "./turn-use-case";
import {
  acceptedCanvasAgentDocumentUrl, addCanvasAgentDocumentMessages,
  CANVAS_AGENT_DOCUMENT_MAX_BYTES, fetchCanvasAgentDocument,
  parseCanvasAgentDocuments, prepareCanvasAgentDocumentUpload,
} from "./chat-documents";

const userId = "user_abc";
const id = "12345678-1234-1234-1234-123456789abc";
const url = `https://abc.public.blob.vercel-storage.com/canvas/agent-documents/${userId}/${id}.pdf`;
const document = { url, name: "brief.pdf" };
const pdf = new TextEncoder().encode("%PDF-1.7\nmock");
const fetcher: typeof fetch = async () => new Response(pdf);

test("PDF URLs require owned trusted exact signed paths and a combined four-attachment limit", () => {
  assert.equal(acceptedCanvasAgentDocumentUrl(url, userId), true);
  for (const bad of [url.replace("https:", "http:"), url.replace(userId, "other"), url.replace("abc.public.blob.vercel-storage.com", "evil.example"), `${url}?redirect=evil`, `${url}#x`, url.replace(id, "%2e%2e"), url.replace(".pdf", ".png"), url.replace("https://", "https://user@")]) {
    assert.equal(acceptedCanvasAgentDocumentUrl(bad, userId), false, bad);
  }
  assert.equal(parseCanvasAgentDocuments([document], userId, 3).ok, true);
  assert.equal(parseCanvasAgentDocuments([document], userId, 4).ok, false);
  for (const raw of [null, {}, [{ ...document, name: "../bad.pdf" }], [{ ...document, url: "https://evil.example" }]])
    assert.equal(parseCanvasAgentDocuments(raw, userId).ok, false);
});

test("send boundary rejects more than four combined attachments before database access", async () => {
  const result = await sendCanvasAgentMessage(userId, { canvasId: "invalid", language: "en", text: "hello", imageUrls: Array(4).fill(`https://abc.public.blob.vercel-storage.com/canvas/uploads/${userId}/a.png`), documents: [document] });
  assert.equal(result.ok, false);
  assert.ok("error" in result && /At most 4/.test(result.error));
});

test("preparation signs only PDF uploads with a bounded size and dedicated owned path", async () => {
  let signed: unknown;
  const prepared = await prepareCanvasAgentDocumentUpload(userId, { fileName: "brief.pdf", size: 100 }, {
    randomId: () => id,
    mintToken: async input => { signed = input; return "signed"; },
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.pathname, `canvas/agent-documents/${userId}/${id}.pdf`);
  assert.equal(prepared.token, "signed");
  assert.deepEqual((signed as { allowedContentTypes: string[] }).allowedContentTypes, ["application/pdf"]);
  assert.equal((signed as { maximumSizeInBytes: number }).maximumSizeInBytes, CANVAS_AGENT_DOCUMENT_MAX_BYTES);
  assert.equal((signed as { addRandomSuffix: boolean }).addRandomSuffix, false);
  for (const size of [0, -1, 1.2, NaN, CANVAS_AGENT_DOCUMENT_MAX_BYTES + 1]) {
    assert.equal((await prepareCanvasAgentDocumentUpload(userId, { fileName: "brief.pdf", size })).ok, false);
  }
  assert.equal((await prepareCanvasAgentDocumentUpload(userId, { fileName: "brief.png", size: 100 })).ok, false);
  assert.equal((await prepareCanvasAgentDocumentUpload(userId, { fileName: "brief.pdf", size: 100 }, { mintToken: async () => { throw new Error("mock"); } })).ok, false);
});

test("bounded download rejects redirects, oversized headers/streams and invalid signatures", async () => {
  let options: RequestInit | undefined;
  assert.deepEqual(await fetchCanvasAgentDocument(document, userId, async (_, init) => { options = init; return new Response(pdf); }), pdf);
  assert.equal(options?.redirect, "error");
  assert.ok(options?.signal instanceof AbortSignal);
  await assert.rejects(fetchCanvasAgentDocument({ ...document, url: "https://evil.example" }, userId, fetcher), /not allowed/);
  await assert.rejects(fetchCanvasAgentDocument(document, userId, async () => new Response("%PDF-", { headers: { "content-length": String(CANVAS_AGENT_DOCUMENT_MAX_BYTES + 1) } })), /10 MB/);
  await assert.rejects(fetchCanvasAgentDocument(document, userId, async () => new Response(new Uint8Array(CANVAS_AGENT_DOCUMENT_MAX_BYTES + 1))), /10 MB/);
  await assert.rejects(fetchCanvasAgentDocument(document, userId, async () => new Response("not pdf")), /signature/);
  await assert.rejects(fetchCanvasAgentDocument(document, userId, async () => new Response(null, { status: 404 })), /download/);
  await assert.rejects(fetchCanvasAgentDocument(document, userId, async () => { throw new TypeError("redirect rejected"); }), /redirect/);
});

test("only newest PDF-bearing turn gets bytes and existing image parts remain", async () => {
  const history = [
    { role: "user" as const, text: "older", documents: [document] },
    { role: "user" as const, text: "latest", documents: [document] },
  ];
  const built = buildCanvasAgentModelMessages({ history, message: "now", imageUrls: [`https://abc.public.blob.vercel-storage.com/canvas/uploads/${userId}/a.png`], historyLimit: 20 });
  let downloads = 0;
  const messages = await addCanvasAgentDocumentMessages({ ...built, history, userId, fetch: async () => { downloads++; return new Response(pdf); } });
  assert.equal(downloads, 1);
  assert.match(JSON.stringify(messages[0]), /Earlier attached PDF/);
  assert.ok(Array.isArray(messages[1].content) && messages[1].content.some(p => p.type === "file"));
  assert.ok(Array.isArray(messages[2].content) && messages[2].content.some(p => p.type === "image"));
});

test("current documents supersede history bytes and metadata survives serialization", async () => {
  const old = { ...document, name: "older.pdf" };
  const history = [{ role: "user" as const, text: "old", documents: [old] }];
  const built = buildCanvasAgentModelMessages({ history, message: "new", historyLimit: 20 });
  const messages = await addCanvasAgentDocumentMessages({ ...built, history, documents: [document], userId, fetch: fetcher });
  assert.ok(Array.isArray(messages[0].content) && !messages[0].content.some(p => p.type === "file"));
  assert.ok(Array.isArray(messages[1].content) && messages[1].content.some(p => p.type === "file" && p.filename === document.name));
  const dto = serializeCanvasAgentMessage({ _id: new ObjectId(), canvasId: new ObjectId(), clerkUserId: userId, role: "user", text: "", language: "en", documents: [document], createdAt: new Date() });
  assert.deepEqual(dto.documents, [document]);
});

test("loop sends document bytes across first and summary calls without refetching", async () => {
  let calls = 0;
  let downloads = 0;
  await runCanvasAgentTurn({ language: "en", message: "", history: [], nodes: [], edges: [], catalog: [], assets: [],
    documents: [document], documentUserId: userId,
    documentFetch: async () => { downloads++; return new Response(pdf); },
    generate: async ({ messages }) => {
      calls++;
      const parts = messages.at(-1)?.content;
      assert.ok(Array.isArray(parts));
      const file = parts.find(p => p.type === "file");
      assert.ok(file && file.type === "file");
      assert.deepEqual(file.data, pdf);
      assert.equal(file.filename, document.name);
      return { text: calls === 1 ? "" : "Read PDF", endedOnToolCalls: calls === 1 };
    },
  });
  assert.equal(calls, 2);
  assert.equal(downloads, 1);
});

test("OpenAI Responses SDK serializes verified PDF bytes as base64 file data", async () => {
  let request = "";
  const model = canvasAgentModel({ apiKey: "mock", fetch: async (_, init) => {
    request = String(init?.body);
    return Response.json({ id: "resp_test", created_at: 0, model: "gpt-6.3-astra", output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "ok", annotations: [] }] }], usage: { input_tokens: 1, output_tokens: 1 } });
  } });
  await generateText({ model, messages: [{ role: "user", content: [{ type: "file", data: pdf, mediaType: "application/pdf", filename: document.name }] }] });
  assert.match(request, /data:application\/pdf;base64,/);
  assert.ok(request.includes(Buffer.from(pdf).toString("base64")));
  assert.ok(request.includes(document.name));
});
