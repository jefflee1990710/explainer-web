import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { promisify } from 'node:util';
import { motionSvg, motionSampler, type MotionScene } from '../../core/motion/scene';
import type { RenderResult } from './frames';

const execute = promisify(execFile);
type Input = {scene: MotionScene; duration: number; fps: number; transparent: boolean; loop: boolean};

// Only our fixed frame driver runs in Chrome. The scene supplies escaped SVG and numeric samples.
export function hyperframesDocument(input: Input) {
  const {duration, fps, loop} = input;
  if (![24,30,60].includes(fps) || !Number.isInteger(duration) || duration < 1 || duration > 30) throw Error('Invalid HyperFrames timing');
  const { scene, animated, at } = motionSampler(input.scene);
  const {width,height} = scene;
  const count = duration * fps;
  const frames = Array.from({length:count}, (_,i) => at(i * duration / (loop ? count : count - 1)));
  const samples = JSON.stringify(frames).replaceAll('<','\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;overflow:hidden}svg{display:block}</style></head><body>
<div id="main" data-composition-id="main" data-no-timeline data-start="0" data-track-index="0" data-duration="${duration}" data-width="${width}" data-height="${height}" data-fps="${fps}" style="width:${width}px;height:${height}px">${motionSvg(scene,0)}</div>
<script>
const root=document.querySelector('div[data-composition-id]');
const nodes=root.querySelectorAll('svg > [id]');
const layers=${JSON.stringify(animated)}.map(i=>nodes[i]);
const frames=${samples};
window.__hyperframes.registerFrameSource({element:root,render(t){
 const frame=frames[Math.min(frames.length-1,Math.max(0,Math.round(t*${fps})))];
 layers.forEach((layer,i)=>{const [transform,opacity,stroke,dash]=frame[i];
 layer.setAttribute('transform',transform);layer.setAttribute('opacity',opacity);layer.setAttribute('stroke',stroke);
 if(dash) layer.setAttribute('stroke-dasharray',dash);else layer.removeAttribute('stroke-dasharray');});
}});
</script></body></html>`;
}

export async function renderHyperframes(input: Input):Promise<RenderResult> {
  const html = hyperframesDocument(input);
  const cli = join(dirname(createRequire(import.meta.url).resolve('hyperframes/package.json')), 'bin/hyperframes.mjs');
  const cwd = await mkdtemp(join(tmpdir(),'scro-hyperframes-'));
  const format = input.transparent ? 'webm' : 'mp4';
  const output = join(cwd,`out.${format}`);
  // Never pass app credentials, project .env files, prompts or user paths to the CLI.
  const env: NodeJS.ProcessEnv = {NODE_ENV:'production',PATH:process.env.PATH,HOME:process.env.HOME,PRODUCER_HEADLESS_SHELL_PATH:process.env.PRODUCER_HEADLESS_SHELL_PATH,
    CI:'1',HYPERFRAMES_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'};
  try {
    await writeFile(join(cwd,'index.html'),html);
    await execute(process.execPath,[cli,'render','--output',output,'--format',format,'--fps',String(input.fps),'--workers','1','--no-browser-gpu'],
      {cwd,env,timeout:900000,killSignal:'SIGKILL',maxBuffer:4*1024*1024});
    const {size}=await stat(output);
    if (!size || size>=128*1024*1024) throw Error('Invalid HyperFrames output size');
    const {stdout}=await execute('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height:format=duration','-of','json',output],{cwd,env,timeout:20000});
    const probe=JSON.parse(stdout);
    if(probe.streams[0]?.width!==input.scene.width || probe.streams[0]?.height!==input.scene.height || !(Math.abs(Number(probe.format.duration)-input.duration)<0.1)) throw Error('Unexpected HyperFrames dimensions or duration');
    for(const [name,seek] of [['first',0],['last',input.duration-1/input.fps]] as const){
      await execute('ffmpeg',['-v','error','-ss',String(seek),...(input.transparent?['-c:v','libvpx-vp9']:[]),'-i',output,'-frames:v','1',`${name}.png`],{cwd,env,timeout:30000});
    }
    return {media:await readFile(output),contentType:input.transparent?'video/webm':'video/mp4',first:await readFile(join(cwd,'first.png')),last:await readFile(join(cwd,'last.png'))};
  } finally { await rm(cwd,{recursive:true,force:true}); }
}
