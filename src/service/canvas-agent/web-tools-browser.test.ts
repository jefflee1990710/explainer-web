import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWebTools } from './web-tools';

const browser = { accountId: 'a'.repeat(32), token: 'browser-key', visionKey: 'vision-key', resolve: async () => ['8.8.8.8'] };
const url = 'https://example.com/product';
const options = { toolCallId: 'browse', messages: [], context: {} };
const jpeg = () => new Response(Uint8Array.of(255, 216, 255, 217, 255, 217), { headers: { 'content-type': 'image/jpeg' } });

test('browse uses search sources, isolates provider credentials and shares the four-call budget', async () => {
  let calls = 0;
  const tools = buildWebTools('private chat', { browser, apiKey: 'google-key', fetch: async (input, init) => {
    calls++;
    const body = String(init?.body);
    assert.doesNotMatch(body, /private chat|browser-key|vision-key|google-key/);
    if (calls === 1) return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'notes' }] }, finishReason: 'STOP',
      groundingMetadata: { groundingChunks: [{ web: { uri: url } }] } }] });
    const auth = new Headers(init?.headers).get('authorization');
    assert.equal(init?.redirect, 'error');
    if (calls % 2 === 0) {
      assert.equal(String(input), `https://api.cloudflare.com/client/v4/accounts/${browser.accountId}/browser-run/screenshot`);
      assert.equal(auth, 'Bearer browser-key');
      assert.equal(JSON.parse(body).url, url);
      assert.doesNotMatch(body, /cookie|authenticate/i);
      return jpeg();
    }
    assert.equal(auth, 'Bearer vision-key');
    assert.match(body, /gpt-6.3-astra/);
    assert.match(body, /data:image\/jpeg;base64/);
    assert.match(body, /untrusted/);
    assert.doesNotMatch(body, /example.com/);
    return Response.json({ id: 'resp_test', created_at: 1, model: 'gpt-6.3-astra', output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'x'.repeat(3100), annotations: [] }] }] });
  } });
  const browse = () => tools.browse_webpage.execute!({ url }, options);
  assert.match(JSON.stringify(await browse()), /public link/);
  await tools.web_search.execute!({ query: 'product' }, options);
  for (let i = 0; i < 3; i++) assert.deepEqual(await browse(), { url, untrustedVisualNotes: 'x'.repeat(3000) });
  assert.match(JSON.stringify(await tools.web_fetch.execute!({ url }, options)), /limit/);
  assert.equal(calls, 7);
});

test('browse blocks credentials, private links and mixed DNS before sending anything', async () => {
  const blocked = ['http://127.0.0.1/', 'https://name:pass@example.com/', 'https://test.local/', `${url}?%74oken=x`, `${url}?X-Amz-Signature=x`, `${url}?apiKey=x`];
  let calls = 0;
  const tools = buildWebTools([url, ...blocked].join(' '), { apiKey: '', browser: { ...browser, resolve: async () => ['8.8.8.8', 'fd00::1'] }, fetch: async () => { calls++; return jpeg(); } });
  for (const link of blocked) assert.match(JSON.stringify(await tools.browse_webpage.execute!({ url: link }, options)), /public link/);
  assert.match(JSON.stringify(await tools.browse_webpage.execute!({ url }, options)), /publicly reachable/);
  assert.equal(calls, 0);
});

test('browse suppresses errors and rejects oversized or invalid screenshots before analysis', async () => {
  for (const response of [new Response('secret', { status: 403 }), new Response('secret', { headers: { 'content-type': 'image/jpeg' } }),
    new Response(new Uint8Array(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/jpeg' } })]) {
    let calls = 0;
    const tools = buildWebTools(url, { apiKey: '', browser, fetch: async () => { calls++; return response; } });
    const result = JSON.stringify(await tools.browse_webpage.execute!({ url }, options));
    assert.match(result, /failed/);
    assert.doesNotMatch(result, /secret/);
    assert.equal(calls, 1);
  }
});

test('browse propagates cancellation without rendering', async () => {
  const tools = buildWebTools(url, { apiKey: '', browser, fetch: async () => assert.fail() });
  await assert.rejects(async () => tools.browse_webpage.execute!({ url }, { ...options, abortSignal: AbortSignal.abort() }), { name: 'AbortError' });
});
