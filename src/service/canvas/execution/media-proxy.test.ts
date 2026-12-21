import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFfmpeg, ffmpegStderr } from '@/service/reel/concat';
import { executeCanvasProxyTask } from "@/service/canvas/execution/media-proxy";

const canvasId = "64b7f0c2a1b2c3d4e5f60718";
const task = (url: string) => ({
  targetId: canvasId,
  payload: { clerkUserId: "u1", nodeId: "n1", url, width: 1920, height: 1080 },
});

describe("canvas proxy task", () => {
  it('keeps the final diagnostic without the banner or signed URLs', async () => {
    const url = 'https://x.public.blob.vercel-storage.com/private.mp4?token=SECRET';
    const result = await executeCanvasProxyTask(task(url), {
      render: async () => { throw new Error(`libswscale 9.0\n${url}: Invalid data found when processing input`); },
    });
    assert.equal(result.outcome, 'failed');
    assert.match(result.error, /Invalid data/);
    assert.doesNotMatch(result.error, /libswscale|private|SECRET|https/);
  });

  it('reports the HTTP failure without passing a URL to FFmpeg', async t => {
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
      assert.equal(options.redirect, 'error');
      return new Response(null, { status: 403 });
    });
    const result = await executeCanvasProxyTask(task('https://x.public.blob.vercel-storage.com/a.mp4?token=SECRET'));
    assert.equal(result.outcome, 'failed');
    assert.match(result.error, /HTTP 403/);
    assert.doesNotMatch(result.error, /SECRET|https/);
  });

  it('transcodes local silent and audio fixtures and diagnoses broken input', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'proxy-test-'));
    const url = 'https://x.public.blob.vercel-storage.com/private.mp4?token=SECRET';
    let body = Buffer.from('broken');
    t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(body)));
    try {
      const broken = await executeCanvasProxyTask(task(url));
      assert.equal(broken.outcome, 'failed');
      assert.match(broken.error, /invalid data|moov atom/i);
      assert.doesNotMatch(broken.error, /libswscale|SECRET/);
      for (const audio of [false, true]) {
        await runFfmpeg(dir, ['-y', '-f', 'lavfi', '-i', 'color=size=1280x720:rate=5',
          ...(audio ? ['-f','lavfi','-i','sine=frequency=440'] : []), '-t','0.4','input.mp4']);
        body = Buffer.from(await readFile(join(dir, 'input.mp4')));
        const result = await executeCanvasProxyTask(task(url), {
          persist: async buf => {
            await writeFile(join(dir, 'out.mp4'), buf);
            return 'saved';
          },
          saveProxyUrl: async () => {},
        });
        assert.equal(result.outcome, 'completed');
        const probe = await ffmpegStderr(dir, ['-i', 'out.mp4']);
        assert.match(probe, /Video: h264.*960x540/);
        assert.equal(/Audio: aac/.test(probe), audio);
      }
    } finally { await rm(dir, {recursive:true, force:true}); }
  });
  it("renders, stores, and saves the proxy for the node", async () => {
    const saved: string[] = [];
    const res = await executeCanvasProxyTask(task("https://x.public.blob.vercel-storage.com/a.mp4"), {
      render: async () => Buffer.from("mp4"),
      persist: async (_buf, pathname) => {
        assert.match(pathname, /^canvas\/u1\/proxy\/[0-9a-f]{16}-540p\.mp4$/);
        return "https://x.public.blob.vercel-storage.com/proxy.mp4";
      },
      saveProxyUrl: async (payload, proxyUrl) => {
        saved.push(`${payload.nodeId}:${proxyUrl}`);
      },
    });
    assert.deepEqual(res, { outcome: "completed", outputUrl: "https://x.public.blob.vercel-storage.com/proxy.mp4" });
    assert.deepEqual(saved, ["n1:https://x.public.blob.vercel-storage.com/proxy.mp4"]);
  });

  it("refuses URLs outside canvas storage without rendering", async () => {
    let rendered = false;
    const res = await executeCanvasProxyTask(task("http://169.254.169.254/latest"), {
      render: async () => {
        rendered = true;
        return Buffer.alloc(0);
      },
    });
    assert.equal(res.outcome, "failed");
    assert.equal(rendered, false);
  });

  it("fails on an incomplete payload or a render error", async () => {
    assert.equal((await executeCanvasProxyTask({ targetId: "bad", payload: {} })).outcome, "failed");
    const res = await executeCanvasProxyTask(task("https://x.public.blob.vercel-storage.com/a.mp4"), {
      render: async () => {
        throw new Error("ffmpeg timed out");
      },
    });
    assert.deepEqual(res, { outcome: "failed", error: "ffmpeg timed out" });
  });
});
