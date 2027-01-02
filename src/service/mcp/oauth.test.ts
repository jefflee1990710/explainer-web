import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId, type MongoClient } from "mongodb";
import {
  registerClient,
  startAuthorization,
  exchangeAuthorization,
  refreshAuthorization,
} from "@modelcontextprotocol/sdk/client/auth.js";
import {
  OAuthMetadataSchema,
  OAuthProtectedResourceMetadataSchema,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { authenticateApiKey, createMcpApiKey, revokeMcpApiKey } from "./api-keys";
import * as oauth from "./oauth";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { GET, POST } from "@/presentation/api/mcp/route";
import type { AppUser } from "@/model/user";

function database() {
  type Row = Record<string, unknown>;
  const rows = new Map<string, Row[]>();
  function collection(name: string) {
    if (!rows.has(name)) rows.set(name, []);
    const data = rows.get(name)!;
    const index = (filter: Row) =>
      data.findIndex((row) =>
        Object.entries(filter).every(([k, v]) => {
          if (v instanceof ObjectId) return v.equals(row[k] as ObjectId);
          if (typeof v === "object" && v !== null) {
            if ("$exists" in v) return k in row === v.$exists;
            if ("$gt" in v) return (row[k] as Date) > (v.$gt as Date);
          }
          return row[k] === v;
        }),
      );
    return {
      createIndex: async () => {},
      insertOne: async (doc: Row) => {
        const row = { _id: new ObjectId(), ...doc };
        data.push(row);
        return { insertedId: row._id };
      },
      find: () => ({ sort: () => ({ toArray: async () => data }) }),
      findOne: async (f: Row) => data[index(f)],
      findOneAndDelete: async (f: Row) => {
        const i = index(f);
        return i < 0 ? null : data.splice(i, 1)[0];
      },
      updateOne: async (f: Row, u: Row) => {
        const row = data[index(f)];
        if (!row) return { modifiedCount: 0, matchedCount: 0 };
        Object.assign(row, u.$set);
        return { modifiedCount: 1, matchedCount: 1 };
      },
    };
  }
  return { collection, rows };
}
test("SDK discovery, browser decision, PKCE, single-use code, refresh and dashboard revocation", async (t) => {
  const db = database();
  const globals = globalThis as typeof globalThis & { _mongoClientPromise?: Promise<MongoClient> };
  const old = globals._mongoClientPromise;
  globals._mongoClientPromise = Promise.resolve({ db: () => db } as unknown as MongoClient);
  t.after(() => {
    globals._mongoClientPromise = old;
  });
  const user = { _id: new ObjectId(), clerkUserId: "u", email: "user@example.org" } as AppUser;
  await db.collection("users").insertOne(user);
  const response = await GET(new Request(oauth.resource));
  assert.equal(response.status, 401);
  assert.match(response.headers.get("WWW-Authenticate")!, /oauth-protected-resource\/api\/mcp/);
  const resource = new URL(oauth.resource);
  const metadata = OAuthMetadataSchema.parse(await oauth.metadata().json());
  assert.equal(
    OAuthProtectedResourceMetadataSchema.parse(await oauth.protectedResource().json()).resource,
    resource.href,
  );
  const redirectUrl = "http://127.0.0.1:5234/callback";
  const fetchFn: typeof fetch = async (url, init) => {
    const req = new Request(url, init);
    return req.url === metadata.registration_endpoint ? oauth.register(req) : oauth.token(req);
  };
  const clientInformation = await registerClient(metadata.issuer, {
    metadata,
    clientMetadata: {
      client_name: "Agent",
      redirect_uris: [redirectUrl],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    fetchFn,
  });
  const options = { metadata, clientInformation, resource, fetchFn };
  const { authorizationUrl, codeVerifier } = await startAuthorization(metadata.issuer, {
    ...options,
    redirectUrl,
    state: "client-state",
  });
  for (const [field, value] of [
    ["resource", "https://example.org/api/mcp"],
    ["code_challenge_method", "plain"],
  ]) {
    const invalid = new URL(authorizationUrl);
    invalid.searchParams.set(field, value);
    assert.equal((await oauth.authorize(new Request(invalid))).status, 400);
  }
  const noState = new URL(authorizationUrl);
  noState.searchParams.delete("state");
  assert.equal((await oauth.authorize(new Request(noState))).status, 303);
  const wrong = new URL(authorizationUrl);
  wrong.searchParams.set("redirect_uri", "https://example.org/other");
  assert.equal((await oauth.authorize(new Request(wrong))).status, 400);
  async function decision(allow: boolean) {
    const start = await oauth.authorize(new Request(authorizationUrl));
    const location = new URL(start.headers.get("location")!);
    const id = location.searchParams.get("id")!;
    const nonce = start.headers.get("set-cookie")!.split(";")[0].split("=")[1];
    assert.equal(await oauth.getConsent(id, "wrong"), null);
    assert.ok(await oauth.getConsent(id, nonce));
    const callback = await oauth.decide(id, nonce, user, allow);
    assert.ok(callback);
    assert.equal(callback.searchParams.get("state"), "client-state");
    assert.equal(await oauth.decide(id, nonce, user, true), null);
    return callback;
  }
  assert.equal((await decision(false)).searchParams.get("error"), "access_denied");
  const authorizationCode = (await decision(true)).searchParams.get("code")!;
  const exchange = (verifier: string) =>
    exchangeAuthorization(metadata.issuer, {
      ...options,
      authorizationCode,
      codeVerifier: verifier,
      redirectUri: redirectUrl,
    });
  await assert.rejects(exchange("x".repeat(48)));
  const first = await exchange(codeVerifier);
  await assert.rejects(exchange(codeVerifier));
  const auth = (value: string) => authenticateApiKey(`Bearer ${value}`, "mcp");
  assert.equal(await authenticateApiKey(`Bearer ${first.access_token}`), null);
  const granted = await auth(first.access_token);
  assert.ok(granted);
  const row = db.rows.get("mcpApiKeys")![0];
  row.accessExpires = new Date(0);
  assert.equal(await auth(first.access_token), null);
  const refresh = (refreshToken: string) =>
    refreshAuthorization(metadata.issuer, { ...options, refreshToken });
  const next = await refresh(first.refresh_token!);
  assert.equal(await auth(first.access_token), null);
  assert.ok(granted.apiKey._id.equals((await auth(next.access_token))!.apiKey._id));
  await assert.rejects(refresh(first.refresh_token!));
  assert.equal(await revokeMcpApiKey("u", String(granted.apiKey._id)), true);
  assert.equal(await auth(next.access_token), null);
  await assert.rejects(refresh(next.refresh_token!));
  const renewed = await exchangeAuthorization(metadata.issuer, {
    ...options,
    authorizationCode: (await decision(true)).searchParams.get("code")!,
    codeVerifier,
    redirectUri: redirectUrl,
  });
  const revoked = await oauth.revoke(
    new Request(metadata.revocation_endpoint!, {
      method: "POST",
      body: new URLSearchParams({ token: renewed.refresh_token!, client_id: clientInformation.client_id }),
    }),
  );
  assert.equal(revoked.status, 200);
  assert.equal(await auth(renewed.access_token), null);
  const legacy = await createMcpApiKey(user, "legacy");
  assert.ok(await auth(legacy.secret));
});

test("registration rejects invalid callback URIs", async () => {
  for (const callback of [
    "invalid",
    "http://example.org/cb",
    "https://example.org/cb#fragment",
    "https://user@example.org/cb",
  ]) {
    const result = await oauth.register(
      new Request(`${oauth.issuer}/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirect_uris: [callback] }),
      }),
    );
    assert.equal(result.status, 400);
  }
});

test("Streamable HTTP discovers Scro, saves tokens, resumes Canvas and renews on reconnect", async (t) => {
  const db = database();
  const globals = globalThis as typeof globalThis & {
    _mongoClientPromise?: Promise<MongoClient>;
    _mongoClient?: MongoClient;
  };
  const old = { _mongoClientPromise: globals._mongoClientPromise, _mongoClient: globals._mongoClient };
  globals._mongoClientPromise = Promise.resolve({ db: () => db } as unknown as MongoClient);
  t.after(() => {
    Object.assign(globals, old);
  });
  const user = { _id: new ObjectId(), clerkUserId: "sdk", email: "sdk@example.org" } as AppUser;
  await db.collection("users").insertOne(user);
  await db.collection("canvas_projects").insertOne({ clerkUserId: "sdk", title: "First Canvas" });
  let clientInfo: Awaited<ReturnType<OAuthClientProvider["clientInformation"]>>;
  let saved: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
  let verifier = "";
  const redirects: URL[] = [];
  const redirectUrl = "http://127.0.0.1:8001/callback";
  const authProvider: OAuthClientProvider = {
    redirectUrl,
    clientMetadata: {
      client_name: "Scro integration test",
      redirect_uris: [redirectUrl],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
    },
    clientInformation: () => clientInfo,
    saveClientInformation(info) {
      clientInfo = info;
    },
    tokens: () => saved,
    saveTokens(tokens) {
      saved = tokens;
    },
    codeVerifier: () => verifier,
    saveCodeVerifier(value) {
      verifier = value;
    },
    state: () => "sdk-state",
    redirectToAuthorization(url) {
      redirects.push(url);
    },
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    assert.equal(url.origin, oauth.issuer);
    switch (url.pathname) {
      case "/api/mcp":
        return req.method === "POST" ? POST(req) : GET(req);
      case "/.well-known/oauth-protected-resource/api/mcp":
        return oauth.protectedResource();
      case "/.well-known/oauth-authorization-server":
        return oauth.metadata();
      case "/oauth/register":
        return oauth.register(req);
      case "/oauth/token":
        return oauth.token(req);
      default:
        throw Error("Unexpected route " + url.pathname);
    }
  };
  function connection() {
    const client = new Client({ name: "agent", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL(oauth.resource), { authProvider, fetch });
    t.after(() => client.close());
    return { client, transport };
  }
  const initial = connection();
  await assert.rejects(initial.client.connect(initial.transport), UnauthorizedError);
  assert.equal(redirects.length, 1);
  assert.equal(redirects[0].pathname, "/oauth/authorize");
  const start = await oauth.authorize(new Request(redirects[0]));
  const page = new URL(start.headers.get("location")!);
  assert.equal(page.pathname, "/oauth/consent");
  const nonce = start.headers.get("set-cookie")!.split(";")[0].split("=")[1];
  const callback = await oauth.decide(page.searchParams.get("id")!, nonce, user, true);
  assert.equal(callback?.searchParams.get("state"), "sdk-state");
  await initial.transport.finishAuth(callback!.searchParams.get("code")!);
  assert.ok(saved?.access_token && saved.refresh_token);
  const before = saved.access_token;
  for (const expired of [false, true]) {
    if (expired) db.rows.get("mcpApiKeys")![0].accessExpires = new Date(0);
    const { client, transport } = connection();
    await client.connect(transport);
    assert.match(client.getInstructions()!, /list_canvases/);
    const result = await client.callTool({ name: "list_canvases", arguments: {} });
    assert.match(JSON.stringify(result.content), /First Canvas/);
  }
  assert.notEqual(saved.access_token, before);
  assert.equal(redirects.length, 1);
});

test("Scro success view offers the approved callback without claiming token storage", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Success } = await import("@/app/oauth/consent/decision");
  const callback = "http://127.0.0.1:8123/return?code=test";
  const html = renderToStaticMarkup(createElement(Success, { callback, zh: true }));
  assert.match(html, /登入成功/);
  assert.ok(html.includes(`href="${callback}"`));
  assert.match(html, /返回 Agent/);
  assert.doesNotMatch(html, /已保存/);
});
