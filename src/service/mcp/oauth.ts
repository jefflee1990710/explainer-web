import { createHash, randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/dao/mongo";
import { mcpApiKeysCollection } from "@/dao/mcp-api-keys";
import type { AppUser } from "@/model/user";
import { getAppUrl, isPublicHttpUrl } from "@/util/app-url";
import { hashApiKey } from "./api-keys";

export const issuer = new URL(getAppUrl()).origin;
export const resource = `${issuer}/api/mcp`;
const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", Pragma: "no-cache" };
export function options() {
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      "Access-Control-Allow-Headers": "Content-Type, MCP-Protocol-Version, Accept",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    },
  });
}
function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}
const invalid = (error = "invalid_request") => json({ error }, 400);
const random = () => randomBytes(32).toString("base64url");
const grantTypes = ["authorization_code", "refresh_token"];
export function protectedResource() {
  return json({
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
    resource_name: "Scro MCP",
  });
}
export function metadata() {
  return json({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    registration_endpoint: `${issuer}/oauth/register`,
    token_endpoint: `${issuer}/oauth/token`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: grantTypes,
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  });
}

const callback = z
  .string()
  .url()
  .max(2048)
  .refine((raw) => {
    if (!URL.canParse(raw)) return false;
    const url = new URL(raw);
    if (
      raw.includes("#") ||
      url.username ||
      url.password ||
      ["code", "error", "state"].some((k) => url.searchParams.has(k))
    )
      return false;
    return url.protocol === "https:"
      ? isPublicHttpUrl(raw)
      : url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  });
const registration = z.object({
  client_name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
    .default("MCP client"),
  redirect_uris: z.array(callback).min(1).max(10),
  token_endpoint_auth_method: z.literal("none").default("none"),
  grant_types: z
    .array(z.enum(["authorization_code", "refresh_token"]))
    .max(2)
    .refine((v) => v.includes("authorization_code"))
    .default(["authorization_code", "refresh_token"]),
  response_types: z.tuple([z.literal("code")]).default(["code"]),
  scope: z.literal("mcp").default("mcp"),
});
type Client = z.infer<typeof registration> & { _id: string };
type Transaction = {
  _id: string;
  client: string;
  name: string;
  redirect: string;
  state: string;
  challenge: string;
  browser: string;
  expires: Date;
  refresh: boolean;
};
type Code = {
  _id: string;
  client: string;
  redirect: string;
  challenge: string;
  expires: Date;
  uid: string;
  userId: ObjectId;
  name: string;
  refresh: boolean;
};
async function collections() {
  const db = await getDb();
  const clients = db.collection<Client>("mcpOAuthClients");
  const transactions = db.collection<Transaction>("mcpOAuthTransactions");
  const codes = db.collection<Code>("mcpOAuthCodes");
  return { clients, transactions, codes };
}
async function body(req: Request, type: string) {
  if (req.headers.get("content-type")?.split(";")[0].trim() !== type || !req.body) return null;
  const reader = req.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16384) {
      await reader.cancel();
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString();
}
export async function register(req: Request) {
  const text = await body(req, "application/json");
  if (!text) return invalid("invalid_client_metadata");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return invalid("invalid_client_metadata");
  }
  const result = registration.safeParse(input);
  if (!result.success) return invalid("invalid_client_metadata");
  const client_id = random();
  const { clients } = await collections();
  await clients.insertOne({ _id: client_id, ...result.data });
  return json({ ...result.data, client_id, client_id_issued_at: Math.floor(Date.now() / 1000) }, 201);
}
function unique(params: URLSearchParams) {
  return [...params.keys()].every((k) => params.getAll(k).length === 1);
}
export const cookieName = (id: string) => `scro_mcp_${id}`;
export async function authorize(req: Request) {
  const p = new URL(req.url).searchParams;
  const challenge = p.get("code_challenge"),
    state = p.get("state") ?? "",
    redirect = p.get("redirect_uri");
  if (
    !unique(p) ||
    (p.has("state") && !state) ||
    state.length > 2048 ||
    !challenge ||
    !/^[\w-]{43}$/.test(challenge) ||
    p.get("code_challenge_method") !== "S256" ||
    p.get("resource") !== resource ||
    p.get("response_type") !== "code" ||
    (p.has("scope") && p.get("scope") !== "mcp") ||
    !redirect
  )
    return invalid();
  const { clients, transactions } = await collections();
  const client = await clients.findOne({ _id: p.get("client_id") ?? "" });
  if (!client || !client.redirect_uris.includes(redirect)) return invalid();
  const id = random(),
    nonce = random();
  await transactions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  await transactions.insertOne({
    _id: id,
    client: client._id,
    redirect,
    state,
    name: client.client_name,
    challenge,
    browser: hashApiKey(nonce),
    expires: new Date(Date.now() + 600000),
    refresh: client.grant_types.includes("refresh_token"),
  });
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${issuer}/oauth/consent?id=${id}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Set-Cookie": `${cookieName(id)}=${nonce}; HttpOnly; SameSite=Lax; Path=/oauth; Max-Age=600${issuer.startsWith("https:") ? "; Secure" : ""}`,
    },
  });
}
function pending(id: string, nonce: string) {
  return { _id: id, browser: hashApiKey(nonce), expires: { $gt: new Date() } };
}
export async function getConsent(id: string, nonce: string) {
  const tx = await (await collections()).transactions.findOne(pending(id, nonce));
  return tx ? { name: tx.name, origin: new URL(tx.redirect).origin } : null;
}
export async function decide(id: string, nonce: string, user: AppUser, allow: boolean) {
  const { transactions, codes } = await collections();
  const tx = await transactions.findOneAndDelete(pending(id, nonce));
  if (!tx) return null;
  const url = new URL(tx.redirect);
  // MCP clients may omit state when using PKCE. Always echo a supplied state verbatim.
  if (tx.state) url.searchParams.set("state", tx.state);
  if (!allow) {
    url.searchParams.set("error", "access_denied");
    return url;
  }
  const code = random();
  await codes.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  await codes.insertOne({
    _id: hashApiKey(code),
    client: tx.client,
    challenge: tx.challenge,
    redirect: tx.redirect,
    uid: user.clerkUserId,
    userId: user._id,
    name: tx.name,
    refresh: tx.refresh,
    expires: new Date(Date.now() + 60000),
  });
  url.searchParams.set("code", code);
  return url;
}
async function form(req: Request) {
  const text = await body(req, "application/x-www-form-urlencoded");
  if (!text) return null;
  const params = new URLSearchParams(text);
  return unique(params) ? params : null;
}
export async function token(req: Request) {
  const p = await form(req);
  const client = p?.get("client_id");
  if (!p || !client || p.get("resource") !== resource || (p.has("scope") && p.get("scope") !== "mcp"))
    return invalid();
  const access_token = `scro_at_${random()}`,
    refresh_token = `scro_rt_${random()}`;
  const now = new Date();
  const keys = await mcpApiKeysCollection();
  const credentials = { keyHash: hashApiKey(access_token), accessExpires: new Date(now.getTime() + 3600000) };
  const refresh = {
    refreshHash: hashApiKey(refresh_token),
    refreshExpires: new Date(now.getTime() + 30 * 86400000),
  };
  let renewable = true;
  if (p.get("grant_type") === "authorization_code") {
    const verifier = p.get("code_verifier") ?? "";
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return invalid("invalid_grant");
    const { codes } = await collections();
    const code = await codes.findOneAndDelete({
      _id: hashApiKey(p.get("code") ?? ""),
      client,
      redirect: p.get("redirect_uri") ?? "",
      challenge: createHash("sha256").update(verifier).digest("base64url"),
      expires: { $gt: now },
    });
    if (!code) return invalid("invalid_grant");
    renewable = code.refresh;
    await keys.createIndex({ keyHash: 1 }, { unique: true });
    await keys.createIndex({ refreshHash: 1 }, { unique: true, sparse: true });
    await keys.insertOne({
      ...credentials,
      ...(renewable ? refresh : {}),
      oauthClient: client,
      clerkUserId: code.uid,
      userId: code.userId,
      name: `OAuth · ${code.name}`.slice(0, 80),
      keyPrefix: "OAuth",
      createdAt: now,
    });
  } else if (p.get("grant_type") === "refresh_token") {
    const updated = await keys.updateOne(
      {
        oauthClient: client,
        refreshHash: hashApiKey(p.get("refresh_token") ?? ""),
        refreshExpires: { $gt: now },
        revokedAt: { $exists: false },
      },
      { $set: { ...credentials, ...refresh } },
    );
    if (!updated.matchedCount) return invalid("invalid_grant");
  } else return invalid("unsupported_grant_type");
  return json({
    access_token,
    token_type: "Bearer",
    expires_in: 3600,
    scope: "mcp",
    ...(renewable ? { refresh_token } : {}),
  });
}
export async function revoke(req: Request) {
  const p = await form(req);
  const value = p?.get("token"),
    client = p?.get("client_id");
  if (!value || !client) return invalid();
  const field = value.startsWith("scro_rt_") ? "refreshHash" : "keyHash";
  await (
    await mcpApiKeysCollection()
  ).updateOne({ oauthClient: client, [field]: hashApiKey(value) }, { $set: { revokedAt: new Date() } });
  return new Response(null, { headers });
}
