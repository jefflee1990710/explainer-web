import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { CanvasProject } from '@/model/canvas';
import { normalizeDepth, readCanvasImageBytes, readDepthSource, type DepthRuntime } from './depth-estimation';
import { validateDepthPair, reframeRatio } from '../core/depth-reframe';

export function fingerprint(value: unknown) {
  return createHash('sha256').update(Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
}

// Include indirect prompt settings and character dependencies, but not other canvas branches.
export function reframeGraphVersion(project: Pick<CanvasProject,'nodes'|'edges'>, nodeId: string) {
  const ids = new Set([nodeId]);
  for (const target of ids) for (const edge of project.edges) if (edge.target === target) ids.add(edge.source);
  return fingerprint([project.nodes.filter(n => ids.has(n.id)).map(({id,type,data}) => ({id,type,data})),
    project.edges.filter(e => ids.has(e.target))]);
}

export async function inspectReframe(viewUrl: string, originalImage: string, depthMap: string, derivedFrom: string | undefined, runtime?: DepthRuntime) {
  const original = await readDepthSource(originalImage, runtime);
  const aspectRatio = reframeRatio(original.width, original.height);
  if (!aspectRatio) throw Error('No supported aspect ratio');
  const map = await readDepthSource(depthMap, runtime);
  const issue = validateDepthPair(original, { ...map, derivedFrom });
  if (issue) throw Error(issue);
  await normalizeDepth(map.png, map.width, map.height, true);
  const view = await readCanvasImageBytes(viewUrl, runtime, 'snapshot');
  const image = sharp(view, { limitInputPixels: 4096 * 4096 });
  const meta = await image.metadata();
  const longest = Math.max(meta.width,meta.height);
  const scale = longest / Math.max(original.width,original.height);
  if (meta.format !== 'png' || (meta.pages ?? 1) !== 1 || (meta.orientation ?? 1) !== 1 ||
      longest > 4096 || (longest < 4096 && scale !== 1) || scale > 1 || Math.min(meta.width,meta.height) < 2 ||
      meta.width !== Math.round(original.width * scale) || meta.height !== Math.round(original.height * scale)) throw Error('Invalid PNG snapshot dimensions');
  await image.timeout({ seconds: 8 }).raw().toBuffer();
  return { aspectRatio, originalVersion: original.version, depthVersion: map.version, snapshotVersion: fingerprint(view) };
}

// The worker checks even mutable allowlisted URLs before handing them to an image provider.
export async function checkReframeReferences(urls: string[], versions: unknown, runtime?: DepthRuntime) {
  if (!Array.isArray(versions) || urls.length !== versions.length || urls.length < 2) throw Error('Missing frozen references');
  for (const [i,url] of urls.entries()) {
    if (fingerprint(await readCanvasImageBytes(url, runtime, i === 0 ? 'snapshot' : undefined)) !== versions[i]) throw Error('Reframe reference changed');
  }
}
