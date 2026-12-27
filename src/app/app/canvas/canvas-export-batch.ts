import { canvasMetrics } from './workspace/local-metrics';
import { canvasDownloadFilename, recordOutputDownload, type CanvasDownloadKind } from './download-canvas-file';

export type ExportRow = { id: string; label: string; kind: CanvasDownloadKind; url: string };
export type ImageSize = { ratio: string; width: number; height: number };
export const imageSizes: ImageSize[] = [
  { ratio: '1:1', width: 1080, height: 1080 },
  { ratio: '4:5', width: 1080, height: 1350 },
  { ratio: '9:16', width: 1080, height: 1920 },
  { ratio: '16:9', width: 1920, height: 1080 },
];
type Job = { name: string; url: string; size?: ImageSize };
export type BatchProgress = { done: number; total: number; failed: string[] };

// Limit UTF-8 filename length even for CJK and emoji labels.
function clean(value: string) {
  return Array.from(value.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim()).slice(0, 26).join('');
}

export function batchPlan(rows: ExportRow[], prefix: string, originals: boolean, sizes: ImageSize[]) {
  const jobs: Job[] = [];
  rows.forEach(({ url, kind, label }, i) => {
    const title = clean(label.replace(/\.(png|jpe?g|gif|webp|avif|webm|mp4|mov|mp3|wav|m4a)$/i, '')) || kind;
    const stem = `${clean(prefix) || 'canvas'} - ${String(i + 1).padStart(3, '0')} - ${title}`;
    if (kind !== 'image' || originals) {
      const ext = canvasDownloadFilename('', '', url, kind).split('.').pop();
      jobs.push({ url, name: `${stem}.${ext}` });
    }
    if (kind === 'image') {
      for (const size of sizes) jobs.push({ url, size, name: `${stem} - ${size.width}x${size.height}.png` });
    }
  });
  return jobs;
}

// The preview and PNG renderer use the same source coordinates.
export function centerCrop(w: number, h: number, width: number, height: number): [number, number, number, number] {
  const cw = Math.min(w, h * width / height);
  const ch = Math.min(h, w * height / width);
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}

async function resize(blob: Blob, { width, height }: ImageSize) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, ...centerCrop(bitmap.width, bitmap.height, width, height), 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('PNG encoding failed')), 'image/png'));
  } finally {
    bitmap.close();
  }
}

async function save(job: Job, source: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(job.size ? await resize(source, job.size) : source);
  link.download = job.name;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

async function load(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Download failed');
  return response.blob();
}

// Keep only one source in memory. A bad variant must not stop other files.
export async function runBatch(jobs: Job[], report: (state: BatchProgress) => void, fetchSource = load, download = save, onDownload = recordOutputDownload) {
  const session = canvasMetrics.current();
  let current: { url: string; blob: Promise<Blob> } | undefined;
  const state: BatchProgress = { done: 0, total: jobs.length, failed: [] };
  let reported = false;
  for (const job of jobs) {
    try {
      if (current?.url !== job.url) current = { url: job.url, blob: fetchSource(job.url) };
      await download(job, await current.blob);
      if (!reported) {
        onDownload();
        reported = true;
      }
      session?.event('export');
    } catch {
      state.failed = [...state.failed, job.name];
    }
    state.done++;
    report({ ...state });
  }
  return state;
}
