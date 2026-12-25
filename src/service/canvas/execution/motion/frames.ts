import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';

export type RenderInput = {
  scene: { width: number; height: number; background: string };
  duration: number;
  fps: number;
  video: boolean;
  transparent: boolean;
  loop: boolean;
  underlay?: Buffer;
};

export type RenderResult = {
  media: Buffer;
  contentType: 'image/png' | 'video/mp4' | 'video/webm';
  first: Buffer;
  last: Buffer;
};

// Bound the final Buffer and disk usage. FFmpeg may overshoot -fs by one packet.
const VIDEO_LIMIT = 128 * 1024 * 1024;
const TIMEOUT_MS = 15 * 60 * 1000;

function encoderArgs({ scene: { width, height }, transparent, fps }: RenderInput) {
  // No lookahead: at 4096² each queued RGBA frame alone would cost 64 MiB.
  const codec = transparent
    ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-deadline', 'realtime', '-cpu-used', '6',
       '-lag-in-frames', '0', '-auto-alt-ref', '0', '-crf', '24', '-b:v', '0']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-crf', '18',
       // 4:2:0 requires even dimensions; never crop or pad an odd canvas.
       '-pix_fmt', width % 2 || height % 2 ? 'yuv444p' : 'yuv420p', '-movflags', '+faststart'];
  return ['-v', 'error', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`,
    '-framerate', String(fps), '-threads', '1', '-i', 'pipe:0', '-filter_threads', '1', '-an',
    ...codec, '-threads', '2', '-fs', String(VIDEO_LIMIT)];
}

/** One in-flight raster, one optional decoded screenshot and two compressed previews.
 * Allow 1–1800 video frames, 4096 px per axis, ≤32 MP screenshot, <128 MiB movie.
 * Run one large job per worker slot. Sharp cancellation is cooperative between native operations.
 */
export async function renderFrames(
  input: RenderInput,
  svgAt: (seconds: number) => string,
  { root = tmpdir(), timeoutMs = TIMEOUT_MS } = {},
): Promise<RenderResult> {
  const { scene: { width, height, background }, fps, duration, video, transparent, loop, underlay } = input;
  if (![width, height].every(n => Number.isInteger(n) && n >= 1 && n <= 4096) ||
      ![24, 30, 60].includes(fps) || !Number.isFinite(duration) || duration < 1 || duration > 30) {
    throw new Error('Invalid motion dimensions, fps or duration');
  }
  const raw = { width, height, channels: 4 as const };
  const deadline = Date.now() + timeoutMs;
  const timeout = new Error('Motion render timed out');
  function remaining() {
    const ms = deadline - Date.now();
    if (ms <= 0) throw timeout;
    return Math.ceil(ms / 1000);
  }
  const base = underlay && await sharp(underlay, { limitInputPixels: 32_000_000 })
    .autoOrient().resize(width, height, { fit: 'contain', background: 'transparent' })
    .toColourspace('srgb').ensureAlpha().raw().timeout({ seconds: remaining() }).toBuffer();

  async function raster(time: number) {
    const svg = Buffer.from(svgAt(time));
    const layer = sharp(svg, { limitInputPixels: width * height }).ensureAlpha();
    const layers: Parameters<typeof layer.composite>[0] = [];
    if (base) layers.push({ input: base, raw, blend: 'dest-over' });
    if (!transparent) {
      // Sharp's flatten runs before composite, so place an opaque matte behind both layers.
      const matte = { create: { ...raw, background: background === 'transparent' ? '#000000' : background } };
      layers.push({ input: matte, blend: 'dest-over' });
    }
    if (layers.length) layer.composite(layers);
    const { data, info } = await layer.raw().timeout({ seconds: remaining() }).toBuffer({ resolveWithObject: true });
    if (info.width !== width || info.height !== height || info.channels !== 4) throw new Error('Unexpected motion frame size');
    return data;
  }
  const png = (frame: Buffer) => sharp(frame, { raw }).png().timeout({ seconds: remaining() }).toBuffer();
  const first = await png(await raster(0));
  remaining();
  if (!video) return { media: first, contentType: 'image/png', first, last: first };

  const count = Math.round(duration * fps);
  let last = first;
  const dir = await mkdtemp(join(root, 'motion-'));
  try {
    const file = join(dir, transparent ? 'video.webm' : 'video.mp4');
    const child = spawn(resolveFfmpegBinary(), [...encoderArgs(input), file], { stdio: ['pipe', 'ignore', 'pipe'] });
    let diagnostic = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4096); });
    let spawnError: Error | undefined;
    child.once('error', err => { spawnError = err; });
    const closed = new Promise<number | null>(resolve => child.once('close', resolve));
    const timer = setTimeout(() => child.kill('SIGKILL'), Math.max(0, deadline - Date.now()));
    async function* frames() {
      // Reuse the PNG rather than retaining a full-size first raster throughout encoding.
      yield await sharp(first).raw().timeout({ seconds: remaining() }).toBuffer();
      for (let i = 1; i < count; i++) {
        remaining();
        // Sample the terminal pose once, except when the player wraps to frame zero.
        const frame = await raster(i * duration / (loop ? count : count - 1));
        if (i === count - 1) last = await png(frame);
        yield frame;
      }
    }
    try {
      // pipeline waits for stdin drain and propagates early encoder exits (EPIPE).
      await pipeline(frames(), child.stdin);
      const code = await closed;
      remaining();
      if (code !== 0) throw new Error(`Motion encoder failed (${code})`);
      if ((await stat(file)).size >= VIDEO_LIMIT) throw new Error('Motion video exceeds 128 MiB');
      const media = await readFile(file);
      return { media, contentType: transparent ? 'video/webm' : 'video/mp4', first, last };
    } catch (error) {
      child.kill('SIGKILL');
      await closed;
      remaining();
      throw spawnError ?? (diagnostic ? new Error(`Motion encoder: ${diagnostic}`, { cause: error }) : error);
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
