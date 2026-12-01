// Run from the repo root with Puppeteer and Chrome installed: node scripts/test-canvas-browser.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import puppeteer from 'puppeteer';

// Replace server boundaries at bundle time. Unexpected browser network requests fail the test.
const mocks = {
  '@/presentation/actions/canvas-agent': 'export const clearCanvasAgentMessagesAction = () => { throw Error("Unexpected clear") }',
  '@/presentation/actions/canvas-explainer': `export const startCanvasExplainerPlanAction = window.fixture.start;
    export const getCanvasExplainerPlanAction = window.fixture.poll;`,
  '@/app/app/canvas/workspace/upload-canvas-media': 'export const uploadCanvasMediaFile = window.fixture.upload',
};
const bundle = await build({
  entryPoints: ['scripts/fixtures/canvas-browser.jsx'], bundle: true, write: false, jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'fixture-actions', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path }) => Object.hasOwn(mocks, path) ? { path, namespace: 'mock' } : undefined);
    api.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ contents: mocks[path] }));
  } }],
});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_EXECUTABLE_PATH || undefined });
try {
  const page = await browser.newPage();
  const origin = 'http://127.0.0.1:4101';
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url() === origin + '/') return req.respond({ contentType: 'text/html', body: '<meta charset="utf-8"><div id="root"></div><script src="/fixture.js"></script>' });
    if (req.url() === origin + '/fixture.js') return req.respond({ contentType: 'application/javascript', body: bundle.outputFiles[0].text });
    if (req.url().startsWith('blob:') || req.url().startsWith('data:')) return req.continue();
    if ((req.url().startsWith(origin + '/') && req.resourceType() === 'image') || req.url() === origin + '/favicon.ico') return req.respond({ status: 204 });
    errors.push(`Unexpected request ${req.url()}`);
    return req.abort();
  });
  await page.evaluateOnNewDocument(() => {
    window.process = { env: { NODE_ENV: 'production' } };
    window.fixture = {
      turns: [], uploads: [], polls: [],
      async start() {
        const count = Number(sessionStorage.getItem('starts')) + 1;
        sessionStorage.setItem('starts', String(count));
        return { ok: true, plannerVideoId: `test-${count}` };
      },
      async poll(input) {
        window.fixture.polls.push(input);
        return window.fixture.failPlan ? { status: 'failed', error: 'Fixture planning failure' } : { status: 'planning' };
      },
      async upload(file) {
        window.fixture.uploads.push(file.name);
        return { ok: true, mediaKind: 'image', url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' };
      },
      async send(input) {
        window.fixture.turns.push(input);
        if (window.fixture.turns.length === 1) return { ok: false };
        return { ok: true, user: { id: 'user', role: 'user', text: input.text, imageUrls: input.imageUrls },
          reply: { id: 'reply', role: 'assistant', text: 'Fixture reply received' } };
      },
    };
  });
  await page.goto(origin);
  assert.deepEqual(errors, []);
  const waitButton = label => page.waitForFunction(text => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === text && !b.disabled), {}, label);
  const clickButton = async label => {
    await waitButton(label);
    await page.evaluate(text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text && !b.disabled).click(), label);
  };
  const waitJob = id => page.waitForFunction(value => JSON.parse(sessionStorage.getItem('nodes'))?.[0].data.toolParams.plannerVideoId === value, {}, id);
  await clickButton('Plan');
  await waitJob('test-1');
  await page.reload();
  await page.waitForFunction(() => document.body.innerText.includes('Planning…') && window.fixture.polls.length > 0);
  await page.evaluate(() => { window.fixture.failPlan = true; });
  await page.waitForFunction(() => document.body.innerText.includes('Fixture planning failure'));
  await clickButton('Plan');
  await waitJob('test-2');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('starts')), '2');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Fixture planning failure')), false);
  console.log('PASS Director starts, resumes polling after reload, reports failure and retries.');

  await page.type('form textarea', 'Please use my image');
  await page.$eval('input[type=file]', input => {
    const files = new DataTransfer();
    files.items.add(new File(['fixture'], 'photo.png', { type: 'image/png' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForSelector('form img[src^="blob:"]');
  await page.click('form button[type=submit]');
  await page.waitForSelector('[role=alert] button');
  await page.click('[role=alert] button');
  await page.waitForFunction(() => document.body.innerText.includes('Fixture reply received'));
  const { turns, uploads } = await page.evaluate(() => ({ turns: window.fixture.turns, uploads: window.fixture.uploads }));
  assert.equal(turns.length, 2);
  assert.deepEqual(turns[0], turns[1]);
  assert.equal(turns[0].text, 'Please use my image');
  assert.equal(turns[0].imageUrls.length, 1);
  assert.deepEqual(uploads, ['photo.png']);
  assert.deepEqual(errors, []);
  console.log('PASS Chat previews one file, preserves the text and URL on retry, uploads once, and shows the reply.');
} finally {
  await browser.close();
}
