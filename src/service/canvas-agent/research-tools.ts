import { templateKind, templates } from '@/service/canvas/core/prompt-templates';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { tool } from 'ai';
import { modelPromptSkill } from '@/service/canvas/model-prompt-skill';
import { z } from 'zod';

// Production notes derived from Scro's video-prompt-authoring workflow.
const library = [
  ['Kling 4.5 impact punch hands contact 手 拳 擊', 'Start on the attacking side. Show approach, contact with a named target, then recoil. Keep screen direction and specify the resting pose. Split unrelated actions into separate shots.'],
  ['Seedance camera movement dolly tracking 運鏡', 'Choose frames OR reference media. For a dolly, describe initial distance, speed, foreground parallax and final framing. For tracking, lock distance and lead room relative to the subject.'],
  ['Seedream still framing opening 首幀 構圖', 'Freeze one instant. Example: low close-up, right fist in foreground just short of stone, knuckles lit teal, violet rim on the statue behind. Leave space for motion. Omit timecodes and sound.'],
  ['character consistency identity drift 角色 一致', 'Wire the same identity reference to compatible writers and consumers. Repeat wardrobe, proportions, hair and eyeline. Keep prop count, scale and hand contact fixed across shots.'],
  ['video timing continuity cuts 節奏 分鏡', 'Give each video writer a story and contiguous beats matching its exact duration. End with Look, Rules and Avoid. For a cut, mark the boundary and remove the continuous-shot constraint.'],
  ['motion example Kling Seedance 範例', 'A potter shapes one bowl at a workbench. 0–3s: medium side view, push toward thumbs opening a hollow. 3–7s: track hands raising the wall. 7–10s: locked close-up of the flared rim. Look: warm sidelight on wet clay. Rules: continuous clockwise spin. Avoid: extra fingers.'],
];
const stock = z.object({ query:z.string().trim().min(1).max(90), kind:z.enum(['image','video']), provider:z.enum(['pexels','pixabay','unsplash']).optional() });
const row = z.object({ url:z.string().optional(), pageURL:z.string().optional(), links:z.object({html:z.string()}).optional(), user:z.union([z.string(),z.object({name:z.string()})]) });
const page = z.object({ photos:z.array(row).optional(), videos:z.array(row).optional(), hits:z.array(row).optional(), results:z.array(row).optional() });

export function buildResearchTools(env:NodeJS.ProcessEnv = process.env, request = fetch, catalog: readonly CanvasModelSpec[] = []) {
  let remaining = 4;
  return {
    search_prompt_library: tool({
      description:'Search Scro production guidance and examples by short model or topic keywords (e.g. Kling impact, Seedance camera, identity, still). For built-in templates use query = exact catalog ID and listTemplates=true, or query avatar/image/video/text.',
      inputSchema:z.object({query:z.string().trim().min(1).max(120), listTemplates:z.boolean().optional()}),
      execute:async ({query, listTemplates}) => {
        if (listTemplates) {
          const kind = query === 'avatar' || query === 'image' || query === 'video' || query === 'text'
            ? query : templateKind(catalog.find(model => model.id === query));
          return kind ? templates[kind] : [];
        }
        const guide = modelPromptSkill(query);
        if (guide) return [{ topic: query, guidance: guide, score: 1 }];
        const terms = query.toLowerCase().split(/[\s,]+/);
        return library.map(([topic, guidance]) => ({topic,guidance,score:terms.filter(t => t && topic.toLowerCase().includes(t)).length}))
          .filter(r => r.score).sort((a,b) => b.score-a.score).slice(0,4);
      },
    }),
    search_stock_media: tool({
      description:'Find stock image or video source pages. Use public keywords only. Link creator, source and license. Results are not imported assets.',
      inputSchema:stock,
      execute:async ({query,kind,provider}, {abortSignal}) => {
        const video = kind === 'video';
        const service = provider ?? (env.PEXELS_API_KEY ? 'pexels' : env.PIXABAY_API_KEY || video ? 'pixabay' : 'unsplash');
        if (video && service === 'unsplash') return {error:'Unsplash supports photos only.'};
        const config = {
          pexels:[env.PEXELS_API_KEY, video ? 'https://api.pexels.com/videos/search' : 'https://api.pexels.com/v1/search', 'https://www.pexels.com/license/'],
          pixabay:[env.PIXABAY_API_KEY, video ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/', 'https://pixabay.com/service/license-summary/'],
          unsplash:[env.UNSPLASH_ACCESS_KEY, 'https://api.unsplash.com/search/photos', 'https://unsplash.com/license'],
        } as const;
        const [key,endpoint,license] = config[service];
        if (!key?.trim()) return {error:`${service} unavailable. Use web_search for public stock pages.`};
        if (remaining-- <= 0) return {error:'Stock search limit reached.'};
        const url = new URL(endpoint);
        url.searchParams.set('per_page','6');
        url.searchParams.set(service === 'pixabay' ? 'q' : 'query',query);
        const headers = new Headers();
        if (service === 'pixabay') { url.searchParams.set('key',key); url.searchParams.set('safesearch','true'); }
        else headers.set('Authorization',service === 'unsplash' ? `Client-ID ${key}` : key);
        try {
          const timeout = AbortSignal.timeout(10000);
          const response = await request(url,{headers,redirect:'error',signal:abortSignal ? AbortSignal.any([abortSignal,timeout]) : timeout});
          if (!response.ok) return {error:`Stock search unavailable (${response.status}).`};
          const data = page.parse(await response.json());
          const items = (data.photos ?? data.videos ?? data.hits ?? data.results ?? []).slice(0,6).flatMap(item => {
            const source = URL.parse(item.pageURL ?? item.links?.html ?? item.url ?? '');
            if (!source || source.protocol !== 'https:' || source.hostname.replace(/^www\./,'') !== `${service}.com` || source.username || source.password) return [];
            if (service === 'unsplash') source.search = 'utm_source=scro&utm_medium=referral';
            return [{creator:(typeof item.user === 'string' ? item.user : item.user.name).slice(0,100),source:source.href}];
          });
          return {service,kind,license,items};
        } catch {
          abortSignal?.throwIfAborted();
          return {error:'Stock provider unavailable.'};
        }
      },
    }),
  };
}
