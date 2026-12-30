import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObjectId } from 'mongodb';
import { charactersCollection } from '@/dao';
import type { CanvasNode } from '@/model/canvas';
import type { AspectRatio, VoLanguage } from '@/model/project';
import type { ResolvedCanvasInputs } from '@/service/canvas/core/graph';
import {
  TALKING_HEAD_CLIP_IMAGE_MODEL,
  TALKING_HEAD_CLIP_VIDEO_MODEL,
  talkingHeadFirstFramePrompt,
  talkingHeadMotionPrompt,
} from '@/service/canvas/core/talking-head-clip';
import {
  TALKING_HEAD_LIGHTING_FALLBACK,
  formatTalkingHeadLighting,
  parseTalkingHeadLighting,
} from '@/service/canvas/core/talking-head-lighting';
import { generateCanvasText } from '@/service/canvas/execution/canvas-text';
import { avatarLevel } from '@/service/canvas/core/avatar-motion';
import { ttsVoiceSource } from '@/service/canvas/core/tts-voice-source';
import { canvasResourceOwner, ownsCanvasResource } from '@/service/canvas/sharing/resource-records';
import { submitGoogleStudioImage } from '@/service/google/studio-image';
import { persistBuffer, persistMedia } from '@/service/higgsfield/persist';
import { submitOpenRouterCanvasVideo } from '@/service/openrouter/generate';
import { runFfmpeg } from '@/service/reel/concat';
import { synthesizeSpeech } from '@/service/voice/elevenlabs';
import {
  FEMALE_NARRATOR_VOICE_ID,
  MALE_NARRATOR_VOICE_ID,
  YUE_FEMALE_NARRATOR_VOICE_ID,
  YUE_MALE_NARRATOR_VOICE_ID,
  ZH_FEMALE_NARRATOR_VOICE_ID,
  ZH_MALE_NARRATOR_VOICE_ID,
  narratorVoiceId,
} from '@/service/voice/voice-swap-target';

type TalkingHeadClipDeps = {
  submitImage: typeof submitGoogleStudioImage;
  persistImageUrl: (url: string, pathname: string) => Promise<string>;
  synthesizeSpeech: typeof synthesizeSpeech;
  persistAudioBuffer: (buffer: Buffer, pathname: string, contentType: string) => Promise<string>;
  applyAudioSpeed: (buffer: Buffer, speed: number) => Promise<Buffer>;
  analyzeBackgroundLighting: (imageUrl: string) => Promise<string>;
  submitVideo: typeof submitOpenRouterCanvasVideo;
  loadCharacterVoiceId: (owner: string, characterId: string, language: VoLanguage) => Promise<string>;
  canvasResourceOwner: typeof canvasResourceOwner;
  ownsCanvasResource: typeof ownsCanvasResource;
};

function readParam(node: CanvasNode, key: string) {
  const value = node.data.toolParams?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function languageOf(node: CanvasNode): VoLanguage {
  const raw = readParam(node, 'language');
  return raw === 'ja' || raw === 'ko' || raw === 'zh' || raw === 'en' || raw === 'yue' ? raw : 'yue';
}

function voiceIdOf(node: CanvasNode) {
  const language = languageOf(node);
  const source = ttsVoiceSource(node.data.toolParams);
  const preset = source === 'clone' ? readParam(node, 'ttsVoiceId') : readParam(node, 'voicePreset');
  const presetMap: Record<string, string> = {
    alan: YUE_MALE_NARRATOR_VOICE_ID, cathy: YUE_FEMALE_NARRATOR_VOICE_ID,
    yu: ZH_MALE_NARRATOR_VOICE_ID, una: ZH_FEMALE_NARRATOR_VOICE_ID,
    brian: MALE_NARRATOR_VOICE_ID, bella: FEMALE_NARRATOR_VOICE_ID,
  };
  if (preset && presetMap[preset.toLowerCase()]) return { voiceId: presetMap[preset.toLowerCase()]!, language };
  if (preset && preset.length >= 10) return { voiceId: preset, language };
  return { voiceId: narratorVoiceId(language, 'female'), language };
}

async function defaultApplyAudioSpeed(buffer: Buffer, speed: number) {
  if (!Number.isFinite(speed) || Math.abs(speed - 1) < 0.01) return buffer;
  const clamped = Math.min(2, Math.max(0.5, speed));
  const dir = await mkdtemp(join(tmpdir(), 'talking-head-tts-'));
  await writeFile(join(dir, 'in.mp3'), buffer);
  await runFfmpeg(dir, ['-y', '-i', 'in.mp3', '-filter:a', `atempo=${clamped}`, '-c:a', 'libmp3lame', 'out.mp3']);
  const { readFile, rm } = await import('node:fs/promises');
  const out = await readFile(join(dir, 'out.mp3'));
  await rm(dir, { recursive: true, force: true });
  return out;
}

function aspectOf(node: CanvasNode): AspectRatio {
  const raw = node.data.aspectRatio ?? node.data.presetId;
  return raw === '16:9' || raw === '1:1' ? raw : '9:16';
}

// Reads background key light for the first-frame prompt. Core stays free of provider calls.
async function analyzeTalkingHeadBackgroundLighting(imageUrl: string) {
  const result = await generateCanvasText({
    model: 'gemini-3.8-flash',
    prompt: [
      'Analyze only the lighting of this background photo.',
      'Return JSON only: {"keyDirection":"...","intensity":"...","color":"...","shadows":"..."}.',
      'keyDirection: where the main light comes from, e.g. upper left, camera right, overhead.',
      'intensity: hard or soft, bright or dim.',
      'color: color temperature and ambient bounce.',
      'shadows: direction and hardness of cast shadows.',
      'If unsure, say unspecified. Do not invent a studio look.',
    ].join(' '),
    refImages: [imageUrl],
  });
  return formatTalkingHeadLighting(parseTalkingHeadLighting(result.text));
}

export async function submitTalkingHeadClip(
  params: {
    clerkUserId: string;
    jobIdHex: string;
    canvasIdHex: string;
    node: CanvasNode;
    inputs: ResolvedCanvasInputs;
  },
  deps?: Partial<TalkingHeadClipDeps>,
) {
  const resolved: TalkingHeadClipDeps = {
    submitImage: submitGoogleStudioImage,
    persistImageUrl: persistMedia,
    synthesizeSpeech,
    persistAudioBuffer: persistBuffer,
    applyAudioSpeed: defaultApplyAudioSpeed,
    analyzeBackgroundLighting: analyzeTalkingHeadBackgroundLighting,
    submitVideo: submitOpenRouterCanvasVideo,
    canvasResourceOwner,
    ownsCanvasResource,
    loadCharacterVoiceId: async (owner, characterId, language) => {
      if (!ObjectId.isValid(characterId)) throw new Error('角色不存在');
      const character = await (await charactersCollection()).findOne({ _id: new ObjectId(characterId), clerkUserId: owner });
      if (!character) throw new Error('角色不存在或未獲授權');
      return character.voiceSamples?.[language]?.elevenVoiceId || character.voiceSample?.elevenVoiceId
        || narratorVoiceId(language, character.voice?.gender);
    },
    ...deps,
  };

  const characterUrl = params.inputs.startImage?.trim();
  const transcript = params.inputs.prompt?.trim() || '';
  if (!characterUrl) throw new Error('Talking Head 需要連接角色參考圖');
  if (!transcript) throw new Error('Talking Head 需要輸入講稿');

  const backgroundUrl = params.inputs.image?.trim();
  const template = params.node.data.toolParams?.avatarTemplate;
  const refs = [characterUrl, ...(backgroundUrl ? [backgroundUrl] : [])];
  let lighting: string | undefined;
  if (backgroundUrl) {
    lighting = await resolved.analyzeBackgroundLighting(backgroundUrl).catch(() => TALKING_HEAD_LIGHTING_FALLBACK);
  }
  const still = await resolved.submitImage({
    model: TALKING_HEAD_CLIP_IMAGE_MODEL,
    prompt: talkingHeadFirstFramePrompt({ template, hasBackground: Boolean(backgroundUrl), lighting }),
    aspectRatio: aspectOf(params.node),
    resolution: params.node.data.resolution === '2k' || params.node.data.resolution === '4k' ? params.node.data.resolution : '1k',
    referenceImageUrls: refs,
  });
  const stillRaw = still.images?.[0]?.url;
  if (still.status === 'failed' || still.status === 'nsfw' || !stillRaw) {
    throw new Error(still.error || 'Talking Head 首幀生成失敗');
  }
  const startImageUrl = await resolved.persistImageUrl(stillRaw, `canvas/${params.clerkUserId}/${params.jobIdHex}-still.png`);

  const source = ttsVoiceSource(params.node.data.toolParams);
  const characterId = readParam(params.node, 'characterId');
  const rawVoice = readParam(params.node, 'ttsVoiceId') ?? readParam(params.node, 'voicePreset');
  if (source === 'clone' && rawVoice && rawVoice.length >= 10) {
    const owner = await resolved.canvasResourceOwner(params.canvasIdHex, params.clerkUserId, 'voice', rawVoice);
    if (!await resolved.ownsCanvasResource('voice', rawVoice, owner)) throw new Error('私人聲音尚未獲擁有者授權');
  }
  const resolvedVoice = voiceIdOf(params.node);
  let voiceId = resolvedVoice.voiceId;
  const language = resolvedVoice.language;
  if (source === 'character' && characterId) {
    const owner = await resolved.canvasResourceOwner(params.canvasIdHex, params.clerkUserId, 'character', characterId);
    voiceId = await resolved.loadCharacterVoiceId(owner, characterId, language);
  }
  const speed = typeof params.node.data.toolParams?.ttsSpeed === 'number' ? params.node.data.toolParams.ttsSpeed : 1;
  const rawAudio = await resolved.synthesizeSpeech(voiceId, transcript, { language });
  const audio = await resolved.applyAudioSpeed(rawAudio, speed);
  const audioUrl = await resolved.persistAudioBuffer(audio, `canvas/${params.clerkUserId}/${params.jobIdHex}.mp3`, 'audio/mpeg');

  const motion = talkingHeadMotionPrompt(template);
  const submitted = await resolved.submitVideo({
    model: TALKING_HEAD_CLIP_VIDEO_MODEL,
    prompt: motion,
    aspectRatio: aspectOf(params.node),
    startImageUrl,
    audioUrl,
    expressiveness: avatarLevel(TALKING_HEAD_CLIP_VIDEO_MODEL, template, params.node.data.toolParams?.expressiveness),
  });
  if (!submitted.request_id) throw new Error('HeyGen Avatar 6 未回傳任務');
  return { externalJobId: submitted.request_id, statusUrl: submitted.status_url };
}
