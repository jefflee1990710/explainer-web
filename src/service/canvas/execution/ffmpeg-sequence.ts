// Compiles an `ffmpeg:sequence` timeline into one FFmpeg command: every clip, transition,
// overlay, text layer, caption track, and audio item in a single filter_complex.

import { pixels, rect } from '../core/sequence/layout';
import type { Region } from '@/model/canvas-sequence';
import { motionPoints, coversFrame, textMotion } from '@/service/canvas/core/sequence/variants';
import type { SequenceLayer } from '@/model/canvas-sequence';
import type { CanvasSequence, SequenceTransition } from "@/model/canvas-sequence";
import { orderedEffects } from '../core/sequence/effects';
import { sequenceVisualGraph } from './ffmpeg-visual';
import { escapeFfmpegFilterPath } from "@/service/canvas/core/captions";
import {
  audioItemSec,
  placeClips,
  sequenceFrameSize,
  sequenceRenderLimitError,
  type SequenceDurations,
} from "@/service/canvas/core/sequence/timeline";
import { atempoChain } from "@/service/canvas/execution/ffmpeg-params";

// Add trusted tags after the shared ASS writer has escaped the user's text.
export function animateSequenceText(ass: string, layer: SequenceLayer, total: number, width: number, height: number) {
  const { ms, rise } = textMotion(layer, total);
  if (layer.box && layer.boxColor) {
    const color = layer.boxColor.slice(1).match(/../g)!.reverse().join('');
    const h = Math.round(Math.min(width,height)*layer.sizePct/100);
    const w = Math.round(width*.92);
    const b = Math.round(h*(layer.text ?? '').split(/\n|\\n/).length*1.3+24);
    const r = Math.min(Math.round((layer.radius??0)*height/100),b/2,w/2);
    const d = Math.round(.45*r);
    const path = `m ${r} 0 l ${w-r} 0 b ${w-d} 0 ${w} ${d} ${w} ${r} l ${w} ${b-r} b ${w} ${b-d} ${w-d} ${b} ${w-r} ${b} l ${r} ${b} b ${d} ${b} 0 ${b-d} 0 ${b-r} l 0 ${r} b 0 ${d} ${d} 0 ${r} 0`;
    ass = ass.replace(/^(Dialogue: )0,((?:[^,\n]*,){8})(.*)$/gm, (_line,prefix,fields,text)=>
      `${prefix}0,${fields}{\\p1\\bord0\\shad0\\1c&H${color}&}${path}{\\p0}\n${prefix}1,${fields}{\\bord0}${text}`);
  }
  if (!ms) return ass;
  const x = width / 2;
  const margin = Math.max(24, Math.round(height * 0.08));
  const y = layer.position === 'top' ? margin : layer.position === 'center' ? height / 2 : height - margin;
  const move = rise ? `\\move(${x},${y + height * rise / 100},${x},${y},0,${ms})` : '';
  return ass.replace(/^(Dialogue: (?:[^,\n]*,){9})/gm, prefix => `${prefix}{\\fad(${ms},${ms})${move}}`);
}

export type SequenceLocalSource = {
  file: string;
  kind: "video" | "image" | "audio";
  durationSec?: number;
  hasAudio?: boolean;
  alphaVp9?: boolean;
};

export type SequenceLocalInputs = {
  // Downloaded media by wired edge id (the timeline's `ref`).
  sources: Record<string, SequenceLocalSource>;
  // One ASS file per text layer id.
  textFiles: Record<string, string>;
  captionsFile?: string;
  fontsDir?: string;
  captionFontsDir?: string;
};

const AUDIO_FORMAT = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";
const n = (v: number) => String(Math.round(v * 1000) / 1000);
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

const XFADE: Record<Exclude<SequenceTransition, "cut">, string> = {
  fade: "fade",
  dissolve: "dissolve",
  wipeleft: "wipeleft",
  wiperight: "wiperight",
  slideleft: "slideleft",
  slideright: "slideright",
};

export function sequenceDurations(local: SequenceLocalInputs): SequenceDurations {
  const out: Record<string, number | undefined> = {};
  for (const [ref, source] of Object.entries(local.sources)) out[ref] = source.durationSec;
  return out;
}

export function buildSequenceFfmpegArgs(seq: CanvasSequence, local: SequenceLocalInputs, outputFile: string): string[] {
  const { width: W, height: H } = sequenceFrameSize(seq);
  const durations = sequenceDurations(local);
  const placed = placeClips(seq, durations);
  placed.forEach((p, i) => {
    const source = local.sources[p.clip.ref];
    if (!source || source.kind !== "video") throw new Error(`第 ${i + 1} 段片段沒有連接影片`);
    if (source.durationSec === undefined && p.clip.outSec === undefined) {
      throw new Error(`無法讀取第 ${i + 1} 段片段的長度，請重新產生或重新上傳`);
    }
    if (p.end - p.start <= 0) throw new Error(`第 ${i + 1} 段片段長度為 0，請檢查入點和出點`);
  });
  const total = placed.length ? placed[placed.length - 1]!.end : 0;
  const limit = sequenceRenderLimitError(seq, total);
  if (limit) throw new Error(limit);

  const args: string[] = ["-y"];
  const filters: string[] = [];
  let inputIndex = 0;
  const addInput = (file: string, pre: string[] = []) => {
    args.push(...pre, "-i", file);
    return inputIndex++;
  };

  const fitRegion = (r:Region) => {
    const {w,h} = pixels(r,W,H);
    const focus = (axis:'x'|'y',initial:number) => {
      let last = initial;
      const terms = [n(last/100)];
      for(const point of r.tracking ?? []) {
        terms.push(`${n((point[axis]-last)/100)}*gte(t,${n(point.at)})`);
        last=point[axis];
      }
      return terms.join('+');
    };
    const scale = `scale=${w}:${h}:force_original_aspect_ratio=`;
    return (r.fit === 'contain' ? `${scale}decrease:force_divisible_by=2,format=yuva420p,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black@0` :
      `${scale}increase:force_divisible_by=2,crop=${w}:${h}:'(iw-ow)*(${focus('x',r.fx)})':'(ih-oh)*(${focus('y',r.fy)})'`) + ',setsar=1';
  };
  const voice = seq.tracks.overlay.find(l => l.kind === 'video' && l.id === seq.primaryAudio);
  // 1. Each clip: input-side seek + length, then the shared frame, rate, and audio format.
  const clipLabels = placed.map((p, i) => {
    const source = local.sources[p.clip.ref]!;
    const srcLen = Math.max(0.04, p.outSec - p.inSec);
    const len = p.end - p.start;
    const k = addInput(source.file, [...(source.alphaVp9 ? ["-c:v","libvpx-vp9"] : []),"-ss", n(p.inSec), "-t", n(srcLen)]);
    const speed = p.clip.speed || 1;
    if (p.clip.region || seq.background) {
      const r = p.clip.region ?? {...rect(),fit:'contain' as const};
      const {x,y} = pixels(r,W,H);
      const bg = seq.background;
      const base = `[${k}:v]setpts=(PTS-STARTPTS)/${n(speed)},fps=${seq.fps}`;
      if (bg?.blur) {
        filters.push(`${base},split[main${i}][copy${i}]`, `[copy${i}]${fitRegion(rect())},boxblur=${Math.round(W*.03)}:2[bg${i}]`);
      } else {
        filters.push(`${base}[main${i}]`);
        const size = `s=${W}x${H}:r=${seq.fps}`;
        filters.push(bg?.gradient ? `gradients=${size}:c0=${bg.color}:c1=${bg.gradient}:x0=0:y0=0:x1=0:y1=${H},trim=end_frame=1,loop=-1:1:0,setpts=N/(${seq.fps}*TB)[bg${i}]` : `color=c=${bg?.color ?? 'black'}:${size}[bg${i}]`);
      }
      filters.push(`[main${i}]${fitRegion(r)}[fg${i}]`, `[bg${i}][fg${i}]overlay=x=${x}:y=${y}:shortest=1,setsar=1,fps=${seq.fps},format=yuv420p,trim=duration=${n(len)}[cv${i}]`);
    } else filters.push(
      `[${k}:v]setpts=(PTS-STARTPTS)/${n(speed)},scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
        `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${seq.fps},format=yuv420p,trim=duration=${n(len)}[cv${i}]`,
    );
    if (source.hasAudio && !voice && !p.clip.muted) {
      const tempo = Math.abs(speed - 1) >= 0.01 ? `,${atempoChain(speed)}` : "";
      const gain = p.clip.gainDb ? `,volume=${n(p.clip.gainDb)}dB` : "";
      filters.push(`[${k}:a]asetpts=PTS-STARTPTS${tempo},${AUDIO_FORMAT}${gain},apad,atrim=duration=${n(len)}[ca${i}]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${n(len)}[ca${i}]`);
    }
    return { v: `cv${i}`, a: `ca${i}` };
  });

  // 2. Joins: runs of cuts become one concat; a transition crossfades into the next run.
  let joinId = 0;
  const concatRun = (run: number[]): { v: string; a: string } => {
    if (run.length === 1) return clipLabels[run[0]!]!;
    const id = joinId++;
    const ins = run.map((i) => `[${clipLabels[i]!.v}][${clipLabels[i]!.a}]`).join("");
    // concat outputs a microsecond timebase; xfade needs both sides at 1/fps.
    filters.push(`${ins}concat=n=${run.length}:v=1:a=1[jr${id}][ja${id}]`, `[jr${id}]settb=1/${seq.fps}[jv${id}]`);
    return { v: `jv${id}`, a: `ja${id}` };
  };
  const runs: number[][] = [];
  placed.forEach((p, i) => {
    if (i === 0 || p.transitionSec > 0) runs.push([i]);
    else runs[runs.length - 1]!.push(i);
  });
  let current = concatRun(runs[0]!);
  for (let r = 1; r < runs.length; r += 1) {
    const first = placed[runs[r]![0]!]!;
    const next = concatRun(runs[r]!);
    const effect = XFADE[first.clip.transitionIn!.effect as Exclude<SequenceTransition, "cut">] ?? "fade";
    const id = joinId++;
    filters.push(
      `[${current.v}][${next.v}]xfade=transition=${effect}:duration=${n(first.transitionSec)}:offset=${n(first.start)}[xv${id}]`,
      `[${current.a}][${next.a}]acrossfade=d=${n(first.transitionSec)}:c1=tri:c2=tri[xa${id}]`,
    );
    current = { v: `xv${id}`, a: `xa${id}` };
  }
  let video = current.v;
  let mainAudio = current.a;

  // 3. Image / video layers, each shown only inside its own window.
  seq.tracks.overlay.forEach((layer, j) => {
    if (layer.kind === "text") return;
    const source = layer.ref ? local.sources[layer.ref] : undefined;
    if (!source) return;
    const start = Math.min(layer.startSec, total);
    const end = layer.endSec !== undefined && layer.endSec > start ? Math.min(layer.endSec, total) : total;
    if (end <= start) return;
    const k =
      source.kind === "image" ? addInput(source.file, ["-loop", "1", "-t", n(total)]) : addInput(source.file,source.alphaVp9?["-c:v","libvpx-vp9"]:[]);
    const cuts = seq.speaker?.id===layer.id ? seq.speaker.cuts : undefined;
    if (cuts || layer === voice) {
      if (!source.hasAudio) throw new Error('選取的主要影片沒有音訊 / Selected video has no audio');
      const speed = layer.speed ?? 1;
      const tempo = speed === 1 ? '' : `,${atempoChain(speed)}`;
      if (!cuts) filters.push(`[${mainAudio}]anullsink`);
      filters.push(`[${k}:a]atrim=start=${n(layer.inSec ?? 0)},asetpts=PTS-STARTPTS${tempo},${AUDIO_FORMAT},atrim=duration=${n(end-start)},adelay=${Math.round(start*1000)}:all=1,apad,atrim=duration=${n(total)}[voice]`);
      if (cuts) filters.push(`[${mainAudio}][voice]amix=inputs=2:normalize=0,alimiter=limit=0.96[mics]`);
      mainAudio = cuts?'mics':'voice';
    }
    if (layer.region) {
      const {x,y} = pixels(layer.region,W,H);
      const trim = source.kind === 'video' ? `trim=start=${n(layer.inSec ?? 0)},` : '';
      const enable = cuts ? cuts.map(c=>`gte(t,${n(c.start)})*lt(t,${n(c.end)})`).join('+') || '0' : `gte(t,${n(start)})*lt(t,${n(end)})`;
      filters.push(`[${k}:v]${trim}setpts=(PTS-STARTPTS)/${n(layer.speed ?? 1)}+${n(start)}/TB,${fitRegion(layer.region)},format=yuva420p,colorchannelmixer=aa=${n(layer.opacity)}[lr${j}]`,
        `[${video}][lr${j}]overlay=x=${x}:y=${y}:enable='${enable}':eof_action=pass[lo${j}]`);
      video = `lo${j}`;
      return;
    }
    if (layer.keyframes?.length || layer.rotationDeg || (layer.cover && layer.scalePct !== 100)) {
      // The secondary stream starts at local zero. Overlay itself uses the main timeline clock.
      const points = motionPoints(layer);
      const curve = (prop: 'x' | 'y' | 'scalePct' | 'opacity' | 'rotationDeg', clock: string) => {
        const terms = [String(points[0]![prop])];
        points.slice(1).forEach((point, i) => {
          const prev = points[i]!;
          const delta = point[prop] - prev[prop];
          if (!delta) return;
          const u = `clip((${clock}-${prev.sec})/${point.sec - prev.sec},0,1)`;
          const eased = point.easing === 'ease-in' ? `${u}^2` : point.easing === 'ease-out' ? `(1-(1-${u})^2)`
            : point.easing === 'ease-in-out' ? `${u}^2*(3-2*${u})` : u;
          terms.push(`(${delta})*${eased}`);
        });
        return terms.join('+');
      };
      const cover = coversFrame(layer) ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,` : '';
      const alpha = points.every(p => p.opacity === 1) ? '' : `,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${curve('opacity', 'T')})':interpolation=nearest`;
      const clock = `t-${n(start)}`;
      // Square padding of w+h keeps every corner visible. Undo the padding at composition.
      const rotated = points.some(p => p.rotationDeg !== 0);
      // Rotate before variable scaling: rotate fixes its output dimensions on the first frame.
      // Carry the original width fraction through the square padding in SAR, then reset it.
      const rotate = rotated ? `,setsar=sar='w/(w+h)':max=65535,rotate=a='(${curve('rotationDeg','t')})*PI/180':ow=iw+ih:oh=iw+ih:c=black@0` : '';
      const halfWidth = `round(${W}*(${curve('scalePct',clock)})/200)`;
      const dx = rotated ? `-overlay_w/2+${halfWidth}` : '';
      const dy = rotated ? `-${halfWidth}` : '';
      filters.push(
        `[${k}:v]setpts=PTS-STARTPTS,fps=${seq.fps},trim=duration=${n(end - start)},${cover}format=gbrap${alpha}${rotate},scale=w='2*round(${W}*(${curve('scalePct','t')})/200${rotated ? '/sar' : ''})':h=-2:eval=frame,setsar=1,format=yuva420p,setpts=PTS+${n(start)}/TB[ov${j}]`,
        `[${video}][ov${j}]overlay=x='${W}*(${curve('x', clock)})/100${dx}':y='${H}*(${curve('y', clock)})/100${dy}':enable='gte(t,${n(start)})*lt(t,${n(end)})':eof_action=pass[lv${j}]`,
      );
      video = `lv${j}`;
      return;
    }
    const shift = source.kind === "video" ? `,setpts=PTS-STARTPTS+${n(start)}/TB` : "";
    const alpha = layer.opacity < 1 ? `,colorchannelmixer=aa=${n(layer.opacity)}` : "";
    const x = Math.round((W * layer.x) / 100);
    const y = Math.round((H * layer.y) / 100);
    // B-roll fills the output even when its source aspect ratio differs from the timeline.
    const scale = coversFrame(layer)
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`
      : `scale=${even((W * layer.scalePct) / 100)}:-2`;
    filters.push(
      `[${k}:v]${scale},format=rgba${alpha}${shift}[ov${j}]`,
      `[${video}][ov${j}]overlay=x=${x}:y=${y}:enable='gte(t,${n(start)})*lt(t,${n(end)})':eof_action=pass[lv${j}]`,
    );
    video = `lv${j}`;
  });

  // Apply effects to the assembled picture before drawing text and captions.
  orderedEffects(seq.effects).forEach((effect, index) => {
    const prefix = `fx${index}_`;
    filters.push(sequenceVisualGraph(effect, video, prefix));
    video = `${prefix}out`;
  });

  // 4. Text layers, then the caption track, drawn by libass.
  const fontsdir = local.fontsDir ? `:fontsdir=${escapeFfmpegFilterPath(local.fontsDir)}` : "";
  const assFiles = [
    ...seq.tracks.overlay.flatMap((layer) => (layer.kind === "text" && local.textFiles[layer.id] ? [local.textFiles[layer.id]!] : [])),
    ...(local.captionsFile ? [local.captionsFile] : []),
  ];
  assFiles.forEach((file, t) => {
    const dir = file === local.captionsFile && local.captionFontsDir ? `:fontsdir=${escapeFfmpegFilterPath(local.captionFontsDir)}` : fontsdir;
    filters.push(`[${video}]subtitles=${escapeFfmpegFilterPath(file)}${dir}[tv${t}]`);
    video = `tv${t}`;
  });

  // 5. Music / voice items, trimmed, faded, delayed to their start, optionally ducked under the clips.
  const items = seq.tracks.audio.flatMap((item) => {
    const source = local.sources[item.ref];
    if (!source || source.kind === "image") return [];
    const len = audioItemSec(item, source.durationSec, total);
    return len > 0.05 ? [{ item, source, len }] : [];
  });
  let audio = mainAudio;
  if (items.length) {
    const duckCount = items.filter((x) => x.item.duck).length;
    const mainLabels = Array.from({ length: duckCount + 1 }, (_, i) => `ma${i}`);
    // concat uses microseconds, while mixing and ducking need a sample-based audio clock.
    filters.push(`[${mainAudio}]asettb=1/48000,asetpts=N/SR/TB,asplit=${mainLabels.length}${mainLabels.map((l) => `[${l}]`).join("")}`);
    let sidechain = 1;
    const mixed = items.map(({ item, source, len }, j) => {
      const k = addInput(source.file, item.loop ? ["-stream_loop", "-1"] : []);
      const steps = [
        `atrim=start=${n(item.inSec)}`,
        "asetpts=PTS-STARTPTS",
        AUDIO_FORMAT,
        `atrim=duration=${n(len)}`,
        item.gainDb ? `volume=${n(item.gainDb)}dB` : "",
        item.fadeInSec > 0 ? `afade=t=in:d=${n(Math.min(item.fadeInSec, len))}` : "",
        item.fadeOutSec > 0 ? `afade=t=out:st=${n(Math.max(0, len - item.fadeOutSec))}:d=${n(Math.min(item.fadeOutSec, len))}` : "",
        item.startSec > 0 ? `adelay=${Math.round(item.startSec * 1000)}:all=1` : "",
      ].filter(Boolean);
      filters.push(`[${k}:a]${steps.join(",")}[mu${j}]`);
      if (!item.duck) return `mu${j}`;
      filters.push(`[mu${j}][ma${sidechain}]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[md${j}]`);
      sidechain += 1;
      return `md${j}`;
    });
    filters.push(
      `[ma0]${mixed.map((l) => `[${l}]`).join("")}amix=inputs=${mixed.length + 1}:duration=first:normalize=0[mix]`,
    );
    audio = "mix";
  }

  return [
    ...args,
    "-filter_complex",
    filters.join(";"),
    "-map",
    `[${video}]`,
    "-map",
    `[${audio}]`,
    "-c:v",
    "libx264",
    "-preset",
    seq.resolution === "4k" ? "faster" : "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(seq.fps),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-t",
    n(total),
    outputFile,
  ];
}
