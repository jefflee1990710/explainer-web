import type { CanvasNode, MotionArtwork } from '@/model/canvas';
import type { ResolvedCanvasInputs } from '../../core/graph';
import { motionOutputType, motionResolutions } from '../../catalog/motion-models';
import { motionSvg, parseMotionScene } from '../../core/motion/scene';
import { readCanvasImageBytes } from '../depth-estimation';
import { generateMotionScene } from './generate-scene';
import { presetMotionScene } from './presets';
import { renderMotion } from './render';
import { alignReelScene, reelSettings } from '../../core/motion/reel';

// Pixel bounds come from the quoted node, never from AI or editor geometry.
export function motionSize(video: boolean, ratio: string, resolution: string) {
  if (!motionResolutions(video ? 'video' : 'image').includes(resolution) ||
      !['16:9','9:16','4:5','1:1','4:3','3:4'].includes(ratio)) throw Error('Unsupported motion format');
  const [w,h] = ratio.split(':').map(Number);
  const pixels = video ? (resolution === '4k' ? 2160 : parseInt(resolution)) : parseInt(resolution) * 1024;
  const unit = pixels / (video ? Math.min(w,h) : Math.max(w,h));
  return { width: Math.round(w * unit / 2) * 2, height: Math.round(h * unit / 2) * 2 };
}

type Request = { node: CanvasNode; inputs: ResolvedCanvasInputs; modelId: string; jobIdHex: string; clerkUserId: string; upstreamScene?: unknown };
type Persist = (data: Buffer, path: string, contentType: string) => Promise<string>;
export async function runMotion(req: Request, persist: Persist, deps = { generateMotionScene, readCanvasImageBytes, renderMotion }) {
  const { modelId, inputs, node: { data } } = req;
  const outputKind = motionOutputType(modelId);
  if (!outputKind) throw Error('Unknown motion tool');
  const video = outputKind === 'video', ui = modelId === 'scro:ui-animation';
  const params = data.toolParams ?? {};
  const reel = reelSettings(params, modelId === 'scro:hyperframes');
  const duration = video ? data.durationSeconds ?? 5 : 1;
  const fps = Number(params.motionFps ?? 30);
  const { width, height } = motionSize(video, data.aspectRatio ?? data.presetId ?? '16:9', data.resolution ?? (video ? '720p' : '2k'));
  const prompt = inputs.prompt?.trim();
  if (!prompt || inputs.refImages.length > 2 || ((ui || modelId === 'scro:svg-refine') && !inputs.refImages.length)) throw Error('Missing prompt or invalid motion references');
  const edit = String(params.motionEdit ?? '').trim();
  const local = params.motionLocal === true && !edit;
  const base = edit || local ? params.motionScene ?? data.motionArtwork?.scene ?? req.upstreamScene : req.upstreamScene;
  const previous = base ? parseMotionScene(base) : undefined;
  const input = { modelId, prompt, width, height, duration, params };
  const images = await Promise.all((local ? inputs.refImages.slice(0, ui ? 1 : 0) : inputs.refImages).map(url => deps.readCanvasImageBytes(url)));
  const preset = !local && !edit && !images.length ? await presetMotionScene({ ...input, audioUrl: inputs.refAudio }) : undefined;
  const source = local ? previous : preset ?? await deps.generateMotionScene({ ...input, images, previous });
  if (!source?.elements.length || source.width !== width || source.height !== height) throw Error('Edited scene does not match output dimensions. Restore the original ratio and resolution or regenerate with AI.');
  const background = params.motionBackground ?? (local && !ui ? source.background : video ? '#12161f' : 'transparent');
  const timed = reel.enabled && !local && !previous ? alignReelScene(source, duration, fps, reel.bpm) : source;
  const scene = parseMotionScene({ ...timed, background: ui ? 'transparent' : background });
  const settings = { scene, duration, fps, video, transparent: background === 'transparent', loop: params.motionLoop === true, underlay: ui ? images[0] : undefined };
  // Never substitute the SVG rasterizer for an explicitly requested HyperFrames render.
  const rendered = modelId === 'scro:hyperframes'
    ? await (await import('./hyperframes')).renderHyperframes(settings)
    : await deps.renderMotion(settings);
  const path = `canvas/${req.clerkUserId}/${req.jobIdHex}`;
  const ext = rendered.contentType.split('/')[1];
  const save = (suffix: string, bytes: Buffer, type = 'image/png') => persist(bytes, path + suffix, type);
  const outputUrl = await save(`.${ext}`, rendered.media, rendered.contentType);
  const svgUrl = await save('.svg', Buffer.from(motionSvg(scene, 0)), 'image/svg+xml');
  const [firstUrl,lastUrl] = video ? await Promise.all([save('-first.png',rendered.first),save('-last.png',rendered.last)]) : [outputUrl,outputUrl];
  const motionArtwork: MotionArtwork = { scene, svgUrl, firstUrl, lastUrl, ...(ui ? { underlayUrl: inputs.refImages[0] } : {}) };
  return { outputUrl, outputKind, motionArtwork };
}
