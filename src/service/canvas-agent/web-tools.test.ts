import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWebTools } from './web-tools';

const options = { toolCallId: 'test', messages: [], context: {} };
const url = 'https://example.com/article';

test('search sources can be read with URL context and share a turn budget', async () => {
  let requests = 0;
  const tools = buildWebTools('private project', { apiKey: 'test', fetch: async (_, init) => {
    requests++;
    const body = String(init?.body);
    assert.doesNotMatch(body, /private project/);
    assert.match(body, requests === 1 ? /googleSearch/ : /urlContext/);
    const metadata = requests === 1 ? { groundingMetadata: { groundingChunks: [{ web: { uri: url, title: 'Article' } }] } }
      : { urlContextMetadata: { urlMetadata: [{ retrievedUrl: url, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' }] } };
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'notes' }] }, finishReason: 'STOP', ...metadata }] });
  } });
  const read = () => tools.web_fetch.execute!({ url }, options);
  assert.match(JSON.stringify(await read()), /public link/);
  assert.match(JSON.stringify(await tools.web_search.execute!({ query: 'article' }, options)), /Article/);
  for (let i = 0; i < 3; i++) assert.deepEqual(await read(), { url, untrustedPageNotes: 'notes' });
  assert.match(JSON.stringify(await read()), /limit/);
  assert.equal(requests, 4);
});

test('only accept public links and discard unverified page content', async () => {
  const blocked = ['http://localhost/', 'http://127.0.0.1/', `${url}?token=secret`];
  const tools = buildWebTools(`請讀取（${url}）。 ${blocked.join(' ')}`, { apiKey: 'test', fetch: async () =>
    Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'invented' }] }, finishReason: 'STOP' }] }) });
  for (const link of blocked) assert.match(JSON.stringify(await tools.web_fetch.execute!({ url: link }, options)), /public link/);
  assert.match(JSON.stringify(await tools.web_fetch.execute!({ url }, options)), /Cannot verify/);
});
