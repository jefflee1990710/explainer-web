export type Point = { x: number; y: number };
export type Stroke = { color: string; size: number; points: Point[] };
type Edit = Stroke | 'clear';
export type History = { past: Edit[]; future: Edit[] };

export function boardSize(ratio: string) {
  const [w, h, extra] = ratio.split(':').map(Number);
  const scale = extra === undefined && w > 0 && h > 0 && Number.isFinite(w / h) ? w / h : 1;
  return {
    width: Math.max(1, Math.round(1280 * Math.min(1, scale))),
    height: Math.max(1, Math.round(1280 / Math.max(1, scale))),
  };
}

// Store strokes rather than full-resolution bitmap snapshots for every undo step.
export function editHistory({ past, future }: History, action: Edit | 'undo' | 'redo'): History {
  if (action === 'undo') return { past: past.slice(0, -1), future: [...past.slice(-1), ...future] };
  if (action === 'redo') return { past: [...past, ...future.slice(0, 1)], future: future.slice(1) };
  return { past: [...past, action], future: [] };
}

export function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, from = 0) {
  const { points, size, color } = stroke;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (let i = from; i < points.length; i++) {
    const start = points[i - 1] ?? points[i];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  }
}

export function replay(canvas: HTMLCanvasElement, base: HTMLImageElement | null, edits: Edit[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const { width, height } = canvas;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const cleared = edits.lastIndexOf('clear');
  if (cleared < 0 && base) {
    const scale = Math.min(width / base.naturalWidth, height / base.naturalHeight);
    const w = base.naturalWidth * scale;
    const h = base.naturalHeight * scale;
    ctx.drawImage(base, (width - w) / 2, (height - h) / 2, w, h);
  }
  for (const edit of edits.slice(cleared + 1)) if (edit !== 'clear') paint(ctx, edit);
}

type Upload = (file: File) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;

export async function saveSketch(canvas: HTMLCanvasElement, upload: Upload) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  // White paper includes a fully erased sketch. Never upload an empty PNG.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  if (new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length / 4).every(p => p === 0xffffffff)) return '';
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG export failed');
  const result = await upload(new File([blob], 'sketch.png', { type: 'image/png' }));
  if (!result.ok) throw new Error(result.error);
  return result.url;
}
