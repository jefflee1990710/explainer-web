import {loadEnvConfig} from '@next/env';
import sharp from 'sharp';
import {put} from '@vercel/blob';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {sendMarketingPhotoToTelegram,sendMarketingVideoToTelegram} from './telegram';
import {submitArgolinkCanvasVideo,fetchArgolinkCanvasVideo} from '../src/service/argolink/client';
import {submitOpenRouterImage} from '../src/service/openrouter/generate';
import {starterCost} from '../src/service/canvas/core/starter-cards';
loadEnvConfig(process.cwd());
const prefix='Marketing/scro-dollar-';
const concepts = {
 A:['A sculptural golden film strip coiling into a trophy, perforated edges and warm specular glints, dark amber haze','Create for $1.','Win $100','in Scro credits.'],
 B:['A miniature orange sailboat sailing out of a floating glass cinema frame into a teal alpine lake at sunrise, splashes caught in flight','Your first','AI video.','$1 free credit for eligible new users.'],
 D4:['A futuristic matte black cinema camera with an explosive crown of lime green powder frozen around its lens, crisp studio lighting','Pay as','you create.','No subscription required.']
};
async function deliver(id:string,bytes:Buffer,caption:string){
 const video=id==='C';const name=`scro-dollar-${id}.${video?'mp4':'jpg'}`;
 await writeFile('Marketing/'+name,bytes,{flag:'wx'});
 const {url}=await put('marketing/'+name,bytes,{access:'public',addRandomSuffix:true,contentType:video?'video/mp4':'image/jpeg'});
 console.log(id,url,bytes.length);
 await (video?sendMarketingVideoToTelegram:sendMarketingPhotoToTelegram)(url,caption);
 if(process.argv.includes('--send-to-telegram')) console.log(id,'Telegram OK');
}
async function still(id:keyof typeof concepts){
 const [scene,line1,line2,sub]=concepts[id];
 const result=await submitOpenRouterImage({model:'bytedance-seed/seedream-5-5',resolution:'1k',aspectRatio:'16:9',prompt:`Wide cinematic product photograph, for a landscape advertising banner. Entire left half is plain black negative space. Place subject centered at 76% across the frame and halfway down, fully visible. ${scene}. Rich blacks, glowing rim light. No text, letters, logos, typography, borders or watermark.`});
 const url=result.images?.[0]?.url;assert(url);
 const bg=url.startsWith('data:')?Buffer.from(url.split(',')[1],'base64'):Buffer.from(await (await fetch(url)).arrayBuffer());
 const copy=Buffer.from(`<svg width="1200" height="675" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop stop-color="#080b11"/><stop offset=".38" stop-color="#080b11" stop-opacity=".95"/><stop offset=".76" stop-color="#080b11" stop-opacity="0"/></linearGradient></defs><rect width="1200" height="675" fill="url(#g)"/><g font-family="Helvetica Neue,Arial,sans-serif" font-weight="bold" fill="white"><text x="121" y="105" font-size="39">Scro</text><text x="64" y="295" font-size="${id==='D4'?75:86}">${line1}</text><text x="64" y="395" font-size="${id==='D4'?75:86}" fill="#c6f24b">${line2}</text><text x="68" y="463" font-size="32">${sub}</text><text x="68" y="598" font-size="24" fill="#c6f24b">${id==='B'?'No card required · Daily limit applies':'The $1 AI Video Challenge'}</text></g></svg>`);
 const logo=await sharp('public/logo-mark.png').resize(48).png().toBuffer();
 await deliver(id,await sharp(bg).resize(1200,675).composite([{input:copy},{input:logo,left:65,top:66}]).jpeg({quality:92}).toBuffer(),`Scro X Ads ${id} · ${line1} ${line2} ${sub}`);
}
async function motion(){
 const price=starterCost('instagram-reel');assert.equal(price,0.72);
 const job=await submitArgolinkCanvasVideo({model:'muse-video-2',durationSeconds:5,aspectRatio:'16:9',prompt:'One continuous five second cinematic macro shot. A tiny bright orange origami sailboat rides a turquoise wave inside a clear glass teacup. Begin tight at water level as the sailboat crests the wave with fine glinting spray, smoothly dolly back revealing the whole cup on a dark cafe counter in golden sunrise light, mist curling behind. Hand folded orange paper, intricate texture, stunning practical miniature realism. No lettering, no people, no cuts, no music, silent.'});
 if(!job.status_url)throw Error(job.error||'No video receipt');
 console.log('C receipt',job.request_id,'Canvas quote',price);
 for(let i=0;i<90;i++){
 await delay(5000);const r=await fetchArgolinkCanvasVideo(job.status_url);
 if(r.video?.url){const response=await fetch(r.video.url);assert(response.ok);const bytes=Buffer.from(await response.arrayBuffer());
 const out=execFileSync('ffmpeg',['-loglevel','error','-i','pipe:0','-an','-c:v','copy','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{input:bytes,maxBuffer:30000000});
 await deliver('C',out,`Scro X Ads C · Muse Video 2 · 5s · Scro 用戶報價 US$${price}`);return;}
 if(['failed','nsfw'].includes(r.status))throw Error(r.error||r.status);
 }throw Error('poll timeout');
}
// Explicit IDs only: do not resubmit a paid job by default.
Promise.allSettled(process.argv.slice(2).filter(id=>id!=='--send-to-telegram').map(id=>id==='C'?motion():still(id as keyof typeof concepts))).then(results=>{for(const r of results)if(r.status==='rejected'){console.error(String(r.reason).slice(0,200));process.exitCode=1;}});
