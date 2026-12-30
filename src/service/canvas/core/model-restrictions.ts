// Pure planning constraints shared by cards, graph tools and execution preflight.
import type { CanvasEdge, CanvasNode, CanvasResolution } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { openRouterMediaPricingIssue } from '@/service/openrouter/media-price';
import { motionOutputType, motionResolutions } from '../catalog/motion-models';
import { motionRestrictionIssues } from './motion-restrictions';
import { layoutIssue } from '../catalog/ffmpeg-layout-model';
import { isImageEstimation } from './image-estimation';
import { DEPTH_REFRAME_MODEL_ID } from './depth-reframe';
import { toolConstraintIssues } from './tool-constraints';
import { GPT_IMAGES, GPT_IMAGE_RESOLUTIONS } from '@/service/argolink/image-models';
import { seedVideoCapabilities } from '@/service/argolink/seed-capabilities';
import { OPENROUTER_ACCOUNT_IMAGE_MODELS, OPENROUTER_ACCOUNT_VIDEO_MODELS } from '@/service/openrouter/account-media-models';
import { GPU_FEATURES_CLOSED_ERROR, isGpuCanvasModelId } from '@/service/comfy/gpu-features';

export function modelRestrictions(spec: Pick<CanvasModelSpec, 'id' | 'providerModelId' | 'category'>) {
  // Muse retains its original catalog entry for ratios and duration options.
  const id = spec.providerModelId === 'muse-video-2' ? 'meta/muse-video-2' : spec.providerModelId || spec.id.replace(/^[^:]+:/, '');
  const seed = seedVideoCapabilities(id);
  const minimax = /^(MiniMax-H3(?:-Max)?|minimax\/hailuo-3(?:-max)?)$/.test(id);
  const omni = spec.id.startsWith('google:') && /^gemini-omni-/.test(id) && spec.category === 'video';
  const account = spec.category === 'video' ? OPENROUTER_ACCOUNT_VIDEO_MODELS.find(m => m.id === id) : OPENROUTER_ACCOUNT_IMAGE_MODELS.find(m => m.id === id);
  const higgsfieldKling45 = id === 'kling-video/v4.5-preview';
  const kling45 = id === 'kling-4.5-preview' || higgsfieldKling45;
  const gptImage = spec.category === 'image' && GPT_IMAGES.some(model => model.id === id);
  const motion = motionOutputType(spec.id);
  const resolutions = motion ? motionResolutions(motion) : gptImage ? [...GPT_IMAGE_RESOLUTIONS] : higgsfieldKling45 ? ['1080p', '480p'] : kling45 ? ['1080p'] : seed?.resolutions ?? account?.resolutions.map(r => r.toLowerCase());
  const defaultResolution = resolutions?.find(r => r === '720p') ?? resolutions?.find(r => r === '2k') ?? resolutions?.find(r => ['1k', '2k', '4k', '480p', '720p', '1080p'].includes(r));
  const durations = spec.category === 'video' && account && 'durations' in account ? account.durations : undefined;
  const exclusiveFrames = Boolean(seed || minimax);
  // Cards and assistant guidance share the provider's first-frame ratio behavior.
  const adaptiveFramesOnly = kling45 || Boolean(seed?.adaptiveFramesOnly);
  const toolHints: Record<string, string> = {
    'scro:normal-estimation': 'requires exactly one originalImage; no prompt or depthMap; one Depth Anything V2 inference plus local gradients; outputs an approximate aligned OpenGL RGB normal PNG, not depth or a numeric tensor',
    'scro:depth-estimation': 'requires originalImage; paid fal Depth Anything V2; outputs aligned near-white grayscale PNG',
    'scro:depth-reframe': 'requires originalImage and depthMap; optional character/outfit refImages and prompt. Choose an imageModelId with room for two mandatory images plus every refImages wire. Generation requires a user-confirmed camera snapshot in the editor. Never submit directly.',
    'scro:character': 'requires prompt OR reference/outfit image; pending connected outputs are allowed',
    'scro:sketch-to-image': 'requires Canvas PNG sketchUrl and reference-capable imageModelId. Optional styleId (auto), prompt and referenceUrl. Sketch and uploaded reference count toward the image limit.',
    'scro:style-transfer': 'requires reference-capable imageModelId; prompt mode needs stylePrompt, preset needs styleId, reference needs refImages and a model accepting two images',
    'scro:tts': 'language yue/zh/en/ja/ko; ttsSpeed 0.5–2; ttsConversational boolean; voice and character IDs must be strings',
    'scro:talking-head-clip': 'requires startImage character photo and transcript prompt; optional background image; Gemini lighting analysis when a background is wired; Nano Banana Pro first frame, ElevenLabs TTS, then HeyGen Avatar 6',
    'ffmpeg:overlay': 'requires image OR overlayVideo in addition to base video',
    'ffmpeg:talking-head-pip': 'requires main video and talking-head overlayVideo; corner and frame are selectable',
    'ffmpeg:crop': 'custom crop requires ffmpegCropW/H >= 2; letterbox mode detects black bars',
    'ffmpeg:text': 'requires non-empty ffmpegText',
    'ffmpeg:keep-ranges': 'requires valid ffmpegRanges, e.g. 0-3, 8-12',
  };
  const hints = [
    ...(toolHints[spec.id] ? [toolHints[spec.id]!] : []),
    ...(exclusiveFrames ? ['startImage/endImage OR refImages/video/refAudio; never mix frame and reference modes'] : []),
    ...(kling45 ? [`endImage requires startImage; no reference assets; ${higgsfieldKling45 ? 3 : 4}–45 whole seconds; ${higgsfieldKling45 ? '1080p default or 480p draft' : '1080p full renders only'}`] : []),
    ...(adaptiveFramesOnly ? ['with startImage, aspect ratio follows the first frame automatically; fixed ratio applies only without a first frame'] : []),
    ...(seed ? ['endImage requires startImage', ...(!seed.audioOnly ? ['audio reference requires an image or video reference'] : [])] : []),
    ...(omni ? ['6 images total across startImage, endImage, refImages; both frames limit duration to 10s'] : []),
    ...(id === 'heygen/heygen-video-1' ? ['with references, startImage becomes a reference, not a fixed first frame'] : []),
    ...(resolutions?.length ? [`resolutions: ${resolutions.join('/')}`] : []),
    ...(durations?.length ? [`duration seconds: ${durations.join('/')}`] : []),
  ];
  return { exclusiveFrames, adaptiveFramesOnly, seed, omni, kling45, resolutions, durations, hints,
    defaultResolution: defaultResolution as CanvasResolution | undefined };
}

export function connectionRestrictionIssue(node: CanvasNode, edges: readonly Pick<CanvasEdge, 'target' | 'targetHandle'>[]): string | undefined {
  if (node.type !== 'model') return;
  const id = node.data.modelId ?? '';
  const rules = modelRestrictions({ id, providerModelId: id.replace(/^[^:]+:/, ''), category: 'video' });
  const handles = edges.filter(e => e.target === node.id).map(e => e.targetHandle);
  if (id === 'ffmpeg:layout') return layoutIssue(node.data.toolParams ?? {}, handles.filter(h => h === 'videos').length, false);
  const hasFrames = handles.some(h => h === 'startImage' || h === 'endImage');
  if (id === 'openrouter:meta/muse-video-2' || id === 'meta/muse-video-2') {
    if (hasFrames) return 'Muse Video 2 uses reference images, not fixed first/last frames.';
    if (handles.some(h => h === 'video' || h === 'refVideo')) return 'Muse Video 2 video references are not enabled until input-duration billing is supported.';
  }
  const hasRefs = handles.some(h => ['refImages', 'video', 'refVideo', 'refAudio'].includes(h));
  if (rules.exclusiveFrames && hasFrames && hasRefs) {
    const label = rules.seed ? 'Seedance' : 'MiniMax H3';
    return `${label} input modes are mutually exclusive: use startImage/endImage OR refImages/video/refAudio. Remove the conflicting connections before adding this wire; to use the start image as a reference, connect it to refImages instead (it will not be a fixed first frame).`;
  }
  if (rules.omni && handles.filter(h => ['startImage', 'endImage', 'refImages'].includes(h)).length > 6) return 'Google Omni accepts at most 6 total images across startImage, endImage and refImages.';
}

export function nodeRestrictionIssues(node: CanvasNode, edges: readonly CanvasEdge[], spec: CanvasModelSpec, catalog?: readonly CanvasModelSpec[], complete = true): string[] {
  const rules = modelRestrictions(spec);
  const issues: string[] = toolConstraintIssues(node, edges, catalog, complete);
  // Guard submission by canonical spec, including graphs saved with provider aliases.
  if (complete && isImageEstimation(spec.id) && (spec.available !== true || spec.runtimeStatus === 'unavailable')) issues.push(spec.id === 'scro:normal-estimation'
    ? 'Normal Estimation is paused because the provider is unavailable.'
    : `${spec.name} is unavailable pending price approval.`);
  if (complete && isGpuCanvasModelId(spec.id) && (spec.available !== true || spec.runtimeStatus === 'unavailable')) {
    issues.push(GPU_FEATURES_CLOSED_ERROR);
  }
  if (complete && spec.id === DEPTH_REFRAME_MODEL_ID) issues.push('Reconstruction requires a user-confirmed editor snapshot.');
  if (spec.provider === 'openrouter' && (spec.category === 'image' || spec.category === 'video')) {
    const issue = openRouterMediaPricingIssue(spec.providerModelId, spec.category);
    if (issue) issues.push(issue);
  }
  const conflict = spec.id === 'ffmpeg:layout'
    ? layoutIssue(node.data.toolParams ?? {}, edges.filter(e => e.target === node.id && e.targetHandle === 'videos').length, complete)
    : connectionRestrictionIssue(node, edges);
  if (conflict) issues.push(conflict);
  const handles = edges.filter(e => e.target === node.id).map(e => e.targetHandle);
  if (motionOutputType(spec.id)) issues.push(...motionRestrictionIssues(node, spec, handles, complete));
  if (spec.providerModelId === 'muse-video-2' && handles.includes('refAudio') && !handles.includes('refImages')) issues.push('Muse Video 2 audio requires an image reference.');
  if (rules.kling45 && handles.includes('endImage') && !handles.includes('startImage')) issues.push('Kling 4.5 endImage requires startImage.');
  if (rules.kling45 && handles.some(h => ['refImages', 'video', 'refVideo', 'refAudio'].includes(h))) issues.push('Kling 4.5 does not support reference assets. Use startImage/endImage.');
  if (rules.seed && handles.includes('endImage') && !handles.includes('startImage')) issues.push('Seedance endImage requires startImage. Connect a start image or remove the end image.');
  if (rules.seed && !rules.seed.audioOnly && handles.includes('refAudio') && !handles.some(h => ['refImages', 'video', 'refVideo'].includes(h))) issues.push('Seedance audio reference requires an image or video reference.');
  // Stored graphs can bypass the interactive connector; enforce every catalog port cap again.
  for (const port of spec.inputs) {
    const count = handles.filter(h => h === port.id).length;
    const max = port.multiple ? port.maxConnections : 1;
    if (count > max) issues.push(`Input ${port.id} accepts at most ${max} connections; got ${count}.`);
  }
  if (spec.supportsAspectRatio && node.data.aspectRatio && spec.presets.some(p => /^\d+:\d+$/.test(p)) && !spec.presets.includes(node.data.aspectRatio)) issues.push(`Unsupported aspectRatio ${node.data.aspectRatio}. Use ${spec.presets.join('/')}.`);
  if (node.data.presetId && spec.presets.length && !spec.presets.includes(node.data.presetId)) issues.push(`Unsupported presetId ${node.data.presetId}. Use ${spec.presets.join('/')}.`);
  const seconds = node.data.durationSeconds;
  if (rules.omni && handles.includes('startImage') && handles.includes('endImage') && seconds !== undefined && seconds > 10) issues.push('Google Omni with both frames supports at most 10s.');
  if (seconds !== undefined && spec.supportsDuration !== false && (spec.minDurationSeconds !== undefined || spec.maxDurationSeconds !== undefined) &&
    (!Number.isFinite(seconds) || seconds < (spec.minDurationSeconds ?? 0) || seconds > (spec.maxDurationSeconds ?? Infinity) || (rules.durations?.length ? !rules.durations.includes(seconds) : (rules.seed || rules.kling45) && !Number.isInteger(seconds)))) issues.push(`Unsupported duration ${seconds}s. Use ${rules.durations?.join('/') ?? `${spec.minDurationSeconds}–${spec.maxDurationSeconds}`} seconds.`);
  if (node.data.resolution && rules.resolutions?.length && !rules.resolutions.includes(node.data.resolution.toLowerCase())) issues.push(`Unsupported resolution ${node.data.resolution}. Use ${rules.resolutions.join('/')}.`);
  return issues;
}
