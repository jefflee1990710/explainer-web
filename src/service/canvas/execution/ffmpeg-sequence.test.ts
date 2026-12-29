import ffmpeg from "ffmpeg-static";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { buildSequenceFfmpegArgs, type SequenceLocalInputs } from "@/service/canvas/execution/ffmpeg-sequence";

const filterOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1]!;

const local = (extra: Partial<SequenceLocalInputs> = {}): SequenceLocalInputs => ({
  sources: {
    e1: { file: "a.mp4", kind: "video", durationSec: 6, hasAudio: true },
    e2: { file: "b.mp4", kind: "video", durationSec: 4, hasAudio: false },
    e3: { file: "logo.png", kind: "image" },
    e4: { file: "bgm.mp3", kind: "audio", durationSec: 3 },
  },
  textFiles: {},
  ...extra,
});

describe("buildSequenceFfmpegArgs", () => {
  it("concats cuts in one run and seeks each clip on the input side", () => {
    const seq = canvasSequenceSchema.parse({
      aspectRatio: "16:9",
      resolution: "720p",
      tracks: { video: [{ id: "a", ref: "e1", inSec: 1, outSec: 3 }, { id: "b", ref: "e2" }] },
    });
    const args = buildSequenceFfmpegArgs(seq, local(), "out.mp4");
    assert.deepEqual(args.slice(0, 7), ["-y", "-ss", "1", "-t", "2", "-i", "a.mp4"]);
    const f = filterOf(args);
    assert.match(f, /scale=1280:720:force_original_aspect_ratio=decrease/);
    assert.match(f, /anullsrc=r=48000:cl=stereo,atrim=duration=4\[ca1\]/);
    assert.match(f, /\[cv0\]\[ca0\]\[cv1\]\[ca1\]concat=n=2:v=1:a=1/);
    assert.doesNotMatch(f, /xfade/);
    assert.deepEqual(args.slice(-3), ["-t", "6", "out.mp4"]);
  });

  it("crossfades at the incoming clip's timeline start and chains atempo for speed", () => {
    const seq = canvasSequenceSchema.parse({
      tracks: {
        video: [
          { id: "a", ref: "e1", speed: 4 },
          { id: "b", ref: "e2", transitionIn: { effect: "slideleft", durationSec: 0.5 } },
        ],
      },
    });
    const f = filterOf(buildSequenceFfmpegArgs(seq, local(), "out.mp4"));
    assert.match(f, /setpts=\(PTS-STARTPTS\)\/4/);
    assert.match(f, /atempo=2,atempo=2/);
    assert.match(f, /xfade=transition=slideleft:duration=0\.5:offset=1/);
    assert.match(f, /acrossfade=d=0\.5/);
  });

  it("layers an image in its window, text and captions, and ducked looped music", () => {
    const seq = canvasSequenceSchema.parse({
      tracks: {
        video: [{ id: "a", ref: "e1" }],
        overlay: [
          { id: "l", kind: "image", ref: "e3", startSec: 1, endSec: 2, opacity: 0.5, scalePct: 20 },
          { id: "t", kind: "text", text: "Hi" },
        ],
        audio: [{ id: "m", ref: "e4", startSec: 1, gainDb: -6, duck: true, loop: true, fadeOutSec: 1 }],
      },
    });
    const args = buildSequenceFfmpegArgs(
      seq,
      local({ textFiles: { t: "t.ass" }, captionsFile: "c.ass", fontsDir: "/fonts" }),
      "out.mp4",
    );
    assert.ok(args.join(" ").includes("-loop 1 -t 6 -i logo.png"));
    assert.ok(args.join(" ").includes("-stream_loop -1 -i bgm.mp3"));
    const f = filterOf(args);
    assert.match(f, /scale=216:-2,format=rgba,colorchannelmixer=aa=0\.5/);
    assert.match(f, /enable='gte\(t,1\)\*lt\(t,2\)'/);
    assert.match(f, /subtitles=t\.ass:fontsdir=\/fonts\[tv0\];\[tv0\]subtitles=c\.ass/);
    assert.match(f, /atrim=duration=5,volume=-6dB,afade=t=out:st=4:d=1,adelay=1000:all=1/);
    assert.match(f, /sidechaincompress/);
    assert.match(f, /amix=inputs=2:duration=first:normalize=0\[mix\]/);
  });

  it("crops full-frame B-roll to cover the output while keeping its audio out of the mix", () => {
    const seq = canvasSequenceSchema.parse({ tracks: {
      video: [{ id: "main", ref: "e1" }],
      overlay: [{ id: "broll-cover", kind: "video", ref: "e2", startSec: 1, endSec: 3, x: 0, y: 0, scalePct: 100, opacity: 1 }],
    } });
    const filter = filterOf(buildSequenceFfmpegArgs(seq, local(), "out.mp4"));
    assert.match(filter, /scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920/);
    assert.doesNotMatch(filter, /\[1:a\]/);
  });

  it("fails clearly on an unwired clip, an unknown length, and the 4K cap", () => {
    const missing = canvasSequenceSchema.parse({ tracks: { video: [{ id: "a", ref: "gone" }] } });
    assert.throws(() => buildSequenceFfmpegArgs(missing, local(), "o.mp4"), /沒有連接影片/);
    const unknown = canvasSequenceSchema.parse({ tracks: { video: [{ id: "a", ref: "e1" }] } });
    const noLen = local();
    noLen.sources.e1 = { file: "a.mp4", kind: "video", hasAudio: true };
    assert.throws(() => buildSequenceFfmpegArgs(unknown, noLen, "o.mp4"), /無法讀取/);
    const big = canvasSequenceSchema.parse({ resolution: "4k", tracks: { video: [{ id: "a", ref: "e1" }] } });
    const long = local();
    long.sources.e1 = { file: "a.mp4", kind: "video", durationSec: 400, hasAudio: true };
    assert.throws(() => buildSequenceFfmpegArgs(big, long, "o.mp4"), /4K/);
  });
});

it('legacy sequences keep their full-frame graph; regions use exact crop and overlay audio', () => {
  const tracks = {video:[{id:'a',ref:'e1'}],overlay:[{id:'b',kind:'video',ref:'e2'}]};
  const inputs = local();
  inputs.sources.e2.hasAudio = true;
  const render = (doc: unknown) => filterOf(buildSequenceFfmpegArgs(canvasSequenceSchema.parse(doc),inputs,'test.mp4'));
  assert.match(render({tracks}), /pad=1080:1920/);
  const region = { x: 0, y: 0, w: 100, h: 50, fit: 'cover', fx: 90, fy: 50 };
  const graph = render({ primaryAudio:'b', tracks:{video:[{...tracks.video[0],region}],overlay:[{...tracks.overlay[0],region:{...region,y:50}}]} });
  assert.match(graph, /crop=1080:960/);
  assert.match(graph, /overlay=x=0:y=960/);
  assert.match(graph, /\[1:a\]/);
  assert.doesNotMatch(graph, /\[0:a\]/);
});

it('renders simultaneous regions, gradients, tracking, blur and speaker cuts with the actual FFmpeg binary',async()=>{
 const {execFileSync}=await import('node:child_process');
 const {mkdtempSync,rmSync}=await import('node:fs');
 const dir=mkdtempSync((await import('node:os')).tmpdir()+'/seq-layout-');
 const binary=ffmpeg; assert.ok(binary);
 const run=(...args:string[])=>execFileSync(binary,['-loglevel','error','-y',...args],{cwd:dir,timeout:20000});
 try {
  for(const [file,color] of [['a.mp4','red'],['b.mp4','blue']])run('-f','lavfi','-i',`color=${color}:s=160x90:r=24`,'-f','lavfi','-i','sine=440','-t','0.5',file);
  const inputs=local();
  for(const id of ['e1','e2']) Object.assign(inputs.sources[id],{durationSec:.5,hasAudio:true});
  const region={x:0,y:0,w:100,h:50,tracking:[{at:0,x:40,y:50}]};
  for(const blur of [false,true]){
    const seq=canvasSequenceSchema.parse({resolution:'720p',fps:24,background:{color:'#112233',gradient:'#123123',blur},
      ...(blur?{speaker:{id:'b',cuts:[{start:0,end:.4}]}}:{primaryAudio:'b'}),
      tracks:{video:[{id:'a',ref:'e1',region}],overlay:[{id:'b',kind:'video',ref:'e2',region:{...region,y:50,fit:'contain'}}]}});
    run(...buildSequenceFfmpegArgs(seq,inputs,'result.mp4'));
    const rgb=run('-i','result.mp4','-frames:v','1','-vf','scale=4:8','-f','rawvideo','-pix_fmt','rgb24','-');
    assert.equal(rgb.length,96);
    assert.ok(rgb[15]>200 && rgb[17]<50 && rgb[77]>160,'red top, blue bottom');
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
