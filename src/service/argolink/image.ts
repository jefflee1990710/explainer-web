import { request } from 'undici';
import type { GenerationSubmitResult } from '@/service/alicloud/generate';
import { argolinkApiKey } from './client';
import { GPT_IMAGES, GPT_IMAGE_LIMIT, GPT_IMAGE_RESOLUTIONS, GPT_IMAGE_SIZES } from './image-models';

type Input = {
  model: string;
  prompt: string;
  aspectRatio: string;
  resolution?: typeof GPT_IMAGE_RESOLUTIONS[number];
  referenceImageUrls?: Array<string | undefined>;
};

export function buildArgolinkImageRequest(input: Input) {
  const { model, aspectRatio, resolution = '2k' } = input;
  const prompt = input.prompt.trim();
  const refs = input.referenceImageUrls ?? [];
  if (!GPT_IMAGES.some(m => m.id === model)) throw new Error('Unsupported ArgoLink image model');
  if (!prompt) throw new Error('請先輸入提示詞');
  const tier = GPT_IMAGE_RESOLUTIONS.indexOf(resolution);
  if (tier < 0 || !Object.hasOwn(GPT_IMAGE_SIZES, aspectRatio)) throw new Error('Unsupported GPT Image size');
  if (refs.length > GPT_IMAGE_LIMIT) throw new Error('GPT Image 最多接受 16 張參考圖');
  const images = refs.map(url => {
    if (!url || !/^https:\/\//i.test(url)) throw new Error('GPT Image 需要 HTTPS 參考圖');
    return { image_url: url };
  });
  return {
    url: `https://argolink.io/v1/images/${images.length ? 'edits' : 'generations'}`,
    body: {
      model, prompt: `${prompt}\n\n${aspectRatio} composition.`,
      size: GPT_IMAGE_SIZES[aspectRatio as keyof typeof GPT_IMAGE_SIZES][tier],
      quality: 'auto', n: 1, response_format: 'url', ...(images.length ? { images } : {}),
    },
  };
}

// The synchronous endpoint can take ten minutes. Never replay an ambiguous paid POST.
async function postImage(url: string, body: string, key: string) {
  const timeout = 660_000;
  const response = await request(url, {
    method: 'POST', body, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    headersTimeout: timeout, bodyTimeout: timeout, signal: AbortSignal.timeout(timeout),
  });
  if (response.statusCode !== 200) {
    await response.body.dump();
    throw new Error(`ArgoLink GPT Image HTTP ${response.statusCode}`);
  }
  return response.body.json();
}

export async function submitArgolinkImage(input: Input, post = postImage, key = argolinkApiKey()): Promise<GenerationSubmitResult> {
  if (!key) throw new Error('尚未設定 ARGOLINK_API_KEY');
  const { url, body } = buildArgolinkImageRequest(input);
  const result = await post(url, JSON.stringify(body), key) as { error?: unknown; data?: { url?: string }[]; id?: string; request_id?: string };
  const output = result?.data?.[0]?.url;
  if (result?.error || typeof output !== 'string' || !/^https:\/\//i.test(output)) throw new Error('ArgoLink GPT Image 未回傳有效圖片');
  return { status: 'completed', request_id: result.request_id || result.id || crypto.randomUUID(), images: [{ url: output }] };
}
