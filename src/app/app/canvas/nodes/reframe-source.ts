import type { CameraV1 } from '@/service/canvas/core/depth-reframe';
import { preset } from './reframe-camera';
import { createScene } from './reframe-scene';

type Sources = { originalImage: string; depthMap: string; derivedFrom?: string };

async function load(url: string, signal: AbortSignal, derivedFrom?: string) {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Unreadable image');
  const blob = await response.blob();
  if (blob.size > 32 * 1024 * 1024) throw Error('Image too large');
  // Bind the quote to the bytes actually rendered, even for an external depth map.
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const version = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  if (derivedFrom !== undefined && version !== derivedFrom) throw Error('Stale depth');
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image', premultiplyAlpha: 'none' });
  if (signal.aborted || bitmap.width * bitmap.height > 32_000_000) {
    bitmap.close();
    throw Error('Image unavailable');
  }
  return { bitmap, version };
}

export async function openReframeScene(target: HTMLCanvasElement, sources: Sources, signal: AbortSignal) {
  const { originalImage, depthMap, derivedFrom } = sources;
  if (!originalImage || !depthMap) throw Error('Inputs changed');
  const photo = await load(originalImage, signal, derivedFrom);
  let map: Awaited<ReturnType<typeof load>>;
  try { map = await load(depthMap, signal); }
  catch (error) { photo.bitmap.close(); throw error; }
  const dimensions = { width: photo.bitmap.width, height: photo.bitmap.height };
  // createScene owns both bitmaps, including on construction failure.
  const scene = createScene(target, photo.bitmap, map.bitmap);
  return { scene, dimensions, versions: { originalVersion: photo.version, depthVersion: map.version } };
}

export async function cardSnapshot(sources: Sources, saved: CameraV1 | undefined, signal: AbortSignal) {
  const camera = saved ?? preset('Original');
  const { scene, versions } = await openReframeScene(document.createElement('canvas'), sources, signal);
  try {
    signal.throwIfAborted();
    return { camera, png: await scene.exportPng(camera), ...versions };
  } finally { scene.dispose(); }
}
