import { motionOutputType } from '../../catalog/motion-models';
import { parseMotionScene, type MotionElement, type MotionKeyframe, type MotionScene } from '../../core/motion/scene';
import { audioStarts } from './preset-audio';
import { chartElements } from './preset-chart';

type Input = { modelId: string; prompt: string; width: number; height: number; duration: number; params: Record<string, unknown>; audioUrl?: string };
const chartStyles = ['bar', 'line', 'pie', 'donut', 'progress', 'counter'];
const kineticStyles = ['bounce', 'typewriter', 'fade', 'slide', 'pop', 'reveal'];
const hex = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

function contrast(background: string) {
  if (background === 'transparent') return '#ffffff';
  const rgb = background.slice(1).slice(0, background.length <= 5 ? 3 : 6);
  const channels = rgb.length === 3 ? [...rgb].map(c => parseInt(c + c, 16)) : [0, 2, 4].map(i => parseInt(rgb.slice(i, i + 2), 16));
  return channels[0] * .299 + channels[1] * .587 + channels[2] * .114 > 155 ? '#12161f' : '#ffffff';
}

async function kinetic(input: Input, style: string, colors: string[]) {
  const { prompt, width, height, duration, audioUrl } = input;
  const quotes = [...prompt.matchAll(/“([^”]+)”|「([^」]+)」|"([^"]+)"/g)];
  if (quotes.length > 1) return;
  const quoted = quotes[0]?.slice(1).find(Boolean);
  // Auto without explicit copy or an audio reference remains a freeform request.
  if (!style && !quoted && !audioUrl) return;
  if (style && !kineticStyles.includes(style)) return;
  const copy = (quoted ?? prompt).trim().replace(/\s+/gu, ' ');
  if (!copy || copy.length > 2048) return;
  const typing = style === 'typewriter';
  const segmenter = new Intl.Segmenter('en', { granularity: typing ? 'grapheme' : 'word' });
  const tokens: string[] = [];
  for (const part of segmenter.segment(copy)) {
    if (!typing && !part.isWordLike && tokens.length) tokens[tokens.length - 1] += part.segment;
    else tokens.push(part.segment);
  }
  if (tokens.length > 128) return;
  const starts = audioUrl ? await audioStarts(audioUrl, duration, tokens.length).catch(() => undefined) : undefined;
  const times = starts && starts[starts.length - 1] <= duration - .06
    ? starts : tokens.map((_, i) => duration * .9 * i / tokens.length);
  if ((typing || style === 'reveal') && tokens.reduce((sum, token, i) => sum + token.length * (tokens.length - i), 0) > 65536) return;
  const elements: MotionElement[] = [];
  const cumulative = typing || style === 'reveal';
  let prefix = '';
  for (const [i, token] of tokens.entries()) {
    prefix += token;
    const text = (cumulative ? prefix : token).trimEnd();
    const size = Math.max(1, Math.min(1024, height * .28, width * .85 / Array.from(cumulative ? copy : text).length));
    const x = width / 2, y = height / 2 + size * .33;
    const start = times[i], end = times[i + 1] ?? duration;
    if (end <= start) return;
    const attack = Math.min((end - start) * .5, .32);
    const initial: MotionKeyframe = { time: start, opacity: 0 };
    const shown: MotionKeyframe = { time: start + attack, opacity: 1, easing: 'ease-out' };
    if (style === 'slide') { initial.x = x - width * .3; shown.x = x; }
    if (style === 'pop' || style === 'bounce') {
      initial.scale = .35; shown.scale = 1;
      if (style === 'bounce') shown.easing = 'bounce';
    }
    if (cumulative) shown.time = start + Math.min(.005, attack);
    const keyframes = [initial, shown];
    if (i + 1 < tokens.length) keyframes.push({ time: end - Math.min(.005, attack / 2), opacity: 1 }, { time: end, opacity: 0 });
    elements.push({ id: `text-${i}`, type: 'text', text, x, y, fill: colors[i % colors.length], fontSize: size, fontWeight: 800, textAnchor: 'middle', opacity: 0, keyframes });
  }
  return elements;
}

export async function presetMotionScene(input: Input): Promise<MotionScene | undefined> {
  const { modelId, params, width, height, duration } = input;
  if (motionOutputType(modelId) !== 'video' || params.motionEdit || params.motionLocal) return;
  const slug = modelId.replace(/^scro:/, '');
  const style = String(params.motionStyle ?? '').trim().toLowerCase();
  const background = String(params.motionBackground || '#12161f');
  const ink = contrast(background);
  const palette = String(params.motionColors ?? '').split(/[,\s]+/).filter(c => hex.test(c));
  const font = String(params.motionFont ?? '').trim();
  const fontFamily = /^[\p{L}\p{N} _,-]{1,100}$/u.test(font) ? font : 'sans-serif';
  let elements: MotionElement[] | undefined;
  if (slug === 'animated-chart') {
    const data = String(params.motionData ?? '').trim();
    if (!data || (style && !chartStyles.includes(style))) return;
    const kind = style || chartStyles.find(s => new RegExp(`\\b${s}\\b`, 'i').test(input.prompt)) || 'bar';
    elements = chartElements(kind, data, width, height, duration, palette.length ? palette : ['#38bdf8', '#c6f24b', '#fb923c', '#c084fc', '#f472b6'], ink);
  } else if (slug === 'kinetic-text') {
    elements = await kinetic(input, style, palette.length ? palette : [ink]);
  }
  if (!elements) return;
  return parseMotionScene({ width, height, background, elements: elements.map(e => e.type === 'text' ? { ...e, fontFamily } : e) });
}
