# AGENTS.md

**Canvas prompt presets:** Only Talking Head offers a motion template selector. Other nodes use direct prompt editing without prompt template selection, append or restore controls; legacy prompt content is preserved. Assistant template discovery/application follows the same restriction. Model execution presets (size/quality), voice and style controls are unchanged.


[Commands](#common-commands) · [Layout](#repository-layout) · [Architecture](#architecture-notes) · [Import rules](#code-style--conventions) · [Environment](#environment-setup)

## Project overview

Scro (scro.io) is an AI-powered explainer-video and canvas studio. Users script,
storyboard, generate characters, produce clip videos, and assemble reels inside a
Next.js web app backed by MongoDB.

**Stack:** Next.js 16.3.5 (App Router, webpack mode) · React 19 · TypeScript 5
strict · MongoDB (native driver, no ORM) · Tailwind CSS v4 · React Flow (`@xyflow/react`) · Zustand · Zod ·
Vercel Blob · Firebase (auth) · Stripe (billing) · FFmpeg · opencut-wasm ·
Ably (canvas real-time) · Yjs (CRDT collaborative text) · Fabric.js (annotation canvas) ·
mediabunny (browser media decode) · Vercel AI SDK

## Billing, Canvas and provider notes

**Pricing (2026-12-17)** `src/service/billing/pricing-policy.ts` sets ×1.8 by default, ×2 for Seedance 2.0/2.5 variants and ×1.8 for active OpenRouter Seedream models ($0.162 for 5.0 Pro 2K before references). Provider catalogs own raw costs. Director quotes pin the still resolution (Nano Banana 2.1 $0.0605/1K or $0.0907/2K) and submitted duration (Hailuo 3 $0.234/s, Avatar IV $0.09/s). Frame refunds use the stored `stillQuote` or, for legacy frames without one, the current project settings. Phase B and retries reuse the paid duration. Story single-shot H3 is capped at 10s. Local post-processing extends visuals for longer voiceovers. HeyGen and Story lip-sync audio that cannot fit at up to 1.45× speed stops submission and triggers the refund flow. Muse Image costs $0.018. FLUX Video Upscale needs measured megapixel-seconds. Wan 2.6/2.7 and Kling v3.0 Pro/Std and O1 lack verified endpoints. These six remain readable but unavailable for execution. GPT-6 requests over 272K input tokens and Haiku 5.5 over 100K use whole-request tiers. New accounts start at $0 and receive US$1 in regular credits once after verified email, outside the legacy daily limit. Existing accounts may manually claim once (20 per Hong Kong day). Approved challenge entries receive a separate one-time US$1 credit, not an increase in the US$1 production budget. Neither offer is a cash purchase or an automatic discount. Packs grant face value; monthly credits still include 10% extra. Use Stripe promotion codes for new offers. Existing balances, paid entitlements and pending Checkout credit quotes are preserved. Only cash purchases pay affiliates (Basic fallback: 4%, 0.75%, 0.25%). `/scroadmin/affiliates` manages access, versioned plans, balances and manual cashout settlement. Each recipient uses their own plan at the original referral tier; per-tier caps of 10%/2%/1% bound mixed-plan totals to 13%. Historical commission snapshots never reprice. New cashouts reserve funds transactionally; paid/rejected settlement verifies the hold, and legacy requests require reconciliation. This records external payments, not automatic transfers. MCP logs track wallet debits net of linked refunds.

**Canvas runs:** Draft runs target text and image nodes only, preserving model settings. Run Flow and Assistant confirmations check the payer and Canvas limits atomically. Active Canvas holds reserve pending work without debiting; bounded flow writers use the current token price for max(16,384, inline prompt UTF-8 bytes + 4,096) input and 8,192 output as a monetary cap, settling actual usage or failing without a debit if exceeded. Unbounded single-node text remains blocked by Canvas limits. Assistant compares Starter/Premium via quote_plan; price changes require rechecking. Assistant video inspection supports a selected interval up to 120 seconds within the 32 MiB input limit. Sequence overlays support position, scale, rotation and opacity keyframes with easing and Ken Burns presets in preview and FFmpeg render. Text overlays support ASS fade and rise presets. Assistant Plan first groups dependent edits for optional approval before graph changes, separate from paid execution.

**Assistant smart editing:** `read_transcript` pages linked Auto Captions in Agent. Agent also supports `create_highlights` (separate 9:16 Sequences), `auto_punch` (timed Motion chain), `smart_broll` and `sound_design` (editable Sequence cues), and `beat_sync` (local music analysis, muted video clips). Prompt cues create idle Seedream 5.5 or Seed Audio nodes subject to normal execution confirmation.

**CPU worker:** Jeff AWS `ap-southeast-1` EC2 `i-089003c53dde14c6c` runs Scro in Docker through the `scro-sequence` systemd service (SSM management, no inbound ports). Set `WORKER_QUEUE_ENABLED=1 WORKER_CPU_ONLY=1 WORKER_CPU_CONCURRENCY=2`; omit `WORKER_SEQUENCE_ONLY`. This handles CPU-lane FFmpeg, external-provider and workflow tasks with domain recovery; GPU lanes and local Comfy cleanup stay disabled. The legacy `WORKER_SEQUENCE_ONLY=1` mode remains available for one-at-a-time Sequence rendering. Vercel Production sets `WORKER_QUEUE_ENABLED=1` for all queued work; leave it off locally for `after()`. GPU jobs require a separate GPU worker. The CPU-only worker writes a heartbeat every sweep; the refresh cron emails the operator after 3 minutes without a heartbeat, then at most hourly until recovery.

**Canvas FFmpeg edits:** 34 catalog entries. Talking Head Overlay (`ffmpeg:talking-head-pip`) places a talking-head clip on a main video at top-left, top-right, bottom-left or bottom-right, with rect, rounded, circle or circle-border frames. Output follows the talking-head length and keeps its speech. Frame Grab defaults to JPEG and supports lossless PNG via `ffmpegFrameFormat` plus optional `ffmpegFileName`. Motion, Callout and Blur use timed percentage coordinates. Audio Enhance needs an audio track. Loop supports repeat, target duration and bounded boomerang. Layout composites 2–4 videos in wire order. Scene Detect runs server-side and returns ranges convertible to an editable Sequence. Burn Subtitles supports static, active-word and karaoke modes using Auto Captions word timings when available and estimated timing for edited or pasted SRT. Cues over 1,024 UTF-16 code units stay static. Sequence preview and export support these dynamic caption modes plus up to 12 native motion, blur, callout and spotlight effects. The Transcript tab picks a caption font (`tracks.captions.font`: sans, heavy, serif, round, hand, pop, pixel) and eight extra Sequence-only art looks. Bundled OFL subsets in `src/service/canvas/execution/fonts/captions/` cover common Traditional, Simplified and Cantonese characters; other glyphs fall back to Noto Sans CJK TC. Deploy the CPU worker before Web, since older workers reject unknown looks. See `pipeline-models.md` for limits.

**Canvas Audio tools:** Text-prompt audio generation includes Google AI Studio Lyria 4 (`lyria-4`, user $0.18/request, ~45–300s), Lyria 3.5 (`lyria-3.5`, $0.144/request, up to ~180s), Lyria 3 Clip (`lyria-3-clip-preview`, $0.072/request, 30s) through `/v1beta/interactions`, and ArgoLink Seed Audio 1.0 (`seed-audio-1.0`, speech/SFX/music, max 120s, 3,000-character prompt) through `/api/v3/tts/create`. Seed reserves $0.432, then atomically settles $0.0036 per rounded-up original output second and refunds the difference. Generated audio is stored in Vercel Blob. No reference inputs or duration slider are exposed yet. Lyria RealTime closed on 2026-12-15 and is excluded. See `pipeline-models.md` for supplier rates and sources.

**Canvas ElevenLabs TTS:** Users can upload their own 5–300s audio sample (up to 10 MB) to create an Instant Voice Clone via `/v1/voices/add`. Clone ownership is stored in `canvas_voices` and uses canvas resource grants. Selecting a character overrides the uploaded clone/preset with that character's language-specific voice, legacy default clone, or language/gender narrator fallback.

**Canvas Character wardrobe:** Saved-character edits keep validated `outfitImages` separate from identity photos. Seedream 5.0 Pro uses numbered garment references for the portrait (excluding pants/shoes), standing image and legacy sheet, reserving two of eight slots for identity anchors. Up to six distinct clothing images, no additional user fee. Downstream image runs retain the generated character reference and wardrobe lock; directly wired outfit overrides remain supported.

**Talking Head Canvas:** The Seedream opening still uses the first 8 distinct reference images in input order.

**Canvas text media inputs:** All 9 Google Gemini text models accept up to 8 images, one video and one audio input. The 9 Claude and 7 GPT-6 text models accept up to 8 images; unverified legacy GPT-5 entries remain text-only. Claude image requests use native ArgoLink Messages because converted Chat Completions drops image URLs; pure text keeps the original route. Google uses AI SDK image/file parts and media Content-Type. See `pipeline-models.md` for sources.

**Legacy Mentalok video processing:** Requests with `videoUrl` fetch live model details. For `metered_output` (including SAM 3.1 Video), omit `durationSec` even if supplied: the server rejects custom duration and derives its own default. Preset-billed models preserve explicit duration or use the selected preset's `durationSec`, then `videoPricing.defaultDurationSec`.

**Canvas 2.5D Reconstruction:** `scro:depth-reframe` supports free local camera editing with an aligned external grayscale depth map. Three.js loads only on editor open or card Run; PNG export (up to 4096 px long edge) is local only. Apply saves camera and source identifiers, never a downstream image. Card Run renders a fresh offscreen snapshot using the matching saved camera or Original if unsaved; changed camera sources require editing again. Editor Generate AI image uses the current camera. Generic execution remains disabled. Ratio matching shares a symmetric 1% relative tolerance across the card and server, choosing the closest standard only within that bound (1376×768 → 16:9; portrait → 9:16). The card and editor show source dimensions versus AI output ratio and generation blockers before quoting. Snapshots retain source dimensions with strict existing resize validation, never a nearest-ratio crop. Quotes, frozen jobs and providers use the same standard ratio. Only explicit Run or Generate AI image clicks authorize asynchronous submission at the displayed price: the server quote must match exactly before confirmation, without a dialog. Save camera only closes without generation. A fresh owned PNG, original and optional character then outfit references are billed at the selected compatible Google, MiniMax or OpenRouter image model's normal resolution/reference rates. The first quote checks the editor's source versions and settings; MiniMax rejects assembled prompts above 32,000 UTF-16 units before billing. A five-minute quote is consumed atomically with the camera, job and debit. Only successful AI images publish; see `pipeline-models.md`.

**Canvas Normal Estimation:** `scro:normal-estimation` takes one Original Image, no depth or prompt. New jobs pin fal Depth Anything V2, fixed $0.018 including local CPU conversion of validated near-white depth to an aligned approximate OpenGL RGB normal PNG. Same allowance, credentials, source checks and refunds as Depth Estimation. No separate normal inference or fallback. Existing MoGe-2 and Marigold receipts poll only their original routes. See `pipeline-models.md`.

**Canvas Depth Estimation:** `scro:depth-estimation` uses fal.ai Depth Anything V2 for a fixed user price of $0.018/image: a Scro allowance of 8 compute seconds × the verified $0.00125/compute-second supplier rate × standard 1.8 markup (not a supplier per-image price or runtime guarantee). Two public samples returned original-size grayscale PNGs in ~1.30/1.70 inference seconds; runtime polarity is near-white (`nearWhite: true`). Web and CPU worker need `FAL_KEY`, MongoDB and Blob configuration; missing credentials block before debit. CPU `api` pool handles dispatch; remove `WORKER_SEQUENCE_ONLY` and deploy both Web and worker. Existing source-version/EXIF checks, flat-map rejection, history/provenance and failure refunds remain. No fallback. See `pipeline-models.md` for evidence and limitations.

**Canvas 45° Scene Cutaway:** `scro:scene-cutaway` takes a prompt and/or up to two ordered references. Both Gemini planning and Seedream receive the same wire order. One multimodal planning call extracts numbered view descriptions, distinctive features with colors/materials, lighting and unified geometry. The renderer receives these details with the original images, defaulting to one realistic space without people, text, labels or invented rooms. Hidden details are inferred, not measured. Scro-funded Gemini 3.8 Flash plans the scene; OpenRouter Seedream 5.0 Pro renders one 4:3 2K still at fixed `IMAGE_COST_USD` ($0.162).

**Canvas Sketch to Image:** `scro:sketch-to-image` dispatches and bills the selected Style Transfer image model. The uploaded PNG sketch controls composition. An optional uploaded reference and wired images guide appearance and count with the sketch against the selected model's limit. Prompt and style preset are optional.

**Canvas queue safety:** With two direct CPU slots, FFmpeg runs separately from API/workflow. Configure `WORKER_FFMPEG_CONCURRENCY`, `WORKER_API_CONCURRENCY`, `WORKER_WORKFLOW_CONCURRENCY` for dedicated pools. Render leases fence publication; proxies transcode local downloads. New failed charges use transactional wallet receipts in `canvas_refund_events` with cron reconciliation. `/scroadmin/workers` shows queue health and settlement evidence. Outdated inputs require version-specific consent; upstream commits wake parked flows.

**Canvas job expiry:** Poll the provider once before failing an overdue job, preserving completed outputs. Pending or unreachable jobs still expire; transient Blob persistence failures remain retryable after the deadline. Job transitions from queued/running and node/history writes share one MongoDB transaction; terminal states cannot overwrite each other, and refund claims require failed status.

**Canvas model preflight:** `src/service/canvas/core/model-restrictions.ts` shares provider input-mode, aggregate image-count, frame dependency, duration-option and resolution checks across graph connections, assistant model listings/workflow validation, cards and job submission. Pending wired outputs count during planning. Seedance and MiniMax H3 frame/reference modes are exclusive; Omni counts frames with references and caps two-frame requests at 10 seconds. Assistant defaults use supported media resolutions; new image nodes and their quotes take the cheapest supported resolution (1k on Nano Banana 3 and Seedream 5.5), keeping the usual default on equal prices. Shared tool constraints also check Character alternative inputs, Style Transfer model/mode requirements, FFmpeg overlay/crop/text/range/trim requirements, and TTS parameter types/ranges without requiring upstream URLs. Partial agent updates allow unfinished drafts; workflow validation and submission enforce conditional required inputs.

**Canvas media inputs:** HeyGen Video supports text-to-video, image-to-video from a start frame alone, and optional image, audio and video references. A start image sent with any reference goes out as an `input_reference`, not a `first_frame`. HeyGen Avatar length follows the audio and has no duration control. Models with an empty duration list (FLUX Video Upscale, Aleph 2) hide duration and omit `duration`. Google Nano Banana 2 Lite uses 1K. Google Omni accepts up to 15 seconds with one frame and up to 10 seconds with both start and end frames, and rejects more than 6 images in total. MiniMax H3 cannot mix start/end frames with reference media.

**Seed model routing:** Seedream uses only OpenRouter `/api/v1/images` (`OPENROUTER_API_KEY`) including saved aliases. At ×1.8, 1K/2K user prices are $0.036/$0.063 + $0.0144 per reference for 5.5, $0.081/$0.162 + $0.0054 per reference for 5.0 Pro and $0.0324 flat for Flash. Fixed-price tools use their base quote. Seedance videos prefer ArgoLink (`ARGOLINK_API_KEY`), including saved OpenRouter canvas model IDs. Same-model OpenRouter fallback requires `OPENROUTER_API_KEY` and the exact catalog intersection: Seedance 2.0 / Fast / Mini / 2.5 / 2.5 Flash. Only pre-accept HTTP 429 or explicit service-unavailable 502/503/504 can fall back once; never validation/moderation/auth/billing failures, ambiguous timeouts/network failures, responses with acceptance evidence, or polls. Fallback rebuilds the original input against OpenRouter's original catalog (not ArgoLink adaptive-frame transforms); actual provider status URLs remain authoritative. MAGI-2 and other single-provider models never fall back; no non-Seed dual-listed media route was found. User pricing is unchanged; fallback supplier cost follows the matching OpenRouter catalog. Scro exposes OpenRouter Seedream 5.0 Pro / 5.0 Flash / 5.5 with 1K/2K, 11 ratios, up to 8 references, and one output per app request. Old Lite / 4.5 IDs remain readable but unavailable. Saved Seedream 4K requests fall back to 2K. Seedance 2.0 / Fast / Mini accept 4–15s and 9 image / 3 video / 3 audio references (15 total); 2.5 accepts 4–30s and 30/10/10 (50 total); 2.5 Flash accepts 4–30s and 10/5/5 (20 total). Base 2.0 and 2.5 support 480p/720p/1080p/4K, Fast/Mini/2.5 Flash support 480p/720p. Frame mode excludes all reference assets, requires a first frame for an end frame, and forces adaptive aspect ratio on 2.5 / 2.5 Flash. Audio-only references require 2.5. Canvas currently exposes one video and one audio reference. Provider edit/extend modes are not exposed. Seedance uses ArgoLink polling; saved OpenRouter jobs retain their original polling URLs. See `pipeline-models.md` for verified sources, prices and media limitations.

**Canvas Plaza AI:** Owners can request an editable English or Traditional Chinese listing from the saved graph via Canvas Assistant’s Google AI Studio `gemini-3.8-flash`. Only bounded, cleaned node text and numbered structure are sent. No media, chat, automatic publication or user credit charge. Title and description limits are 120 and 2,000 UTF-16 code units.

**Canvas assistant:** Agent and output inspection use only Google AI Studio `gemini-3.8-flash` via `@ai-sdk/google` (`GOOGLE_GENERATIVE_AI_API_KEY` or `GOOGLE_API_KEY`). No model or provider fallback; up to two same-model retries before any output, honoring `retry-after`. Each chat step allows 300s and 16,384 output tokens with `thinkingLevel` low (Plan medium). The system prompt and tool set stay fixed for the whole turn so Gemini can reuse the cached prefix; the canvas snapshot and project memory ride on the latest user message. Consecutive read-only tool calls run in parallel, a third identical consecutive call is skipped, the last step disables tools to force a reply, and the repair pass continues the same conversation. Streaming allows 120s to first output and 90s between output chunks. Tool continuation preserves call IDs; approval tools stop the loop immediately. Agent is the only assistant mode. Validated edits apply directly except when review is required. Paid execution requires separate human confirmation. Threads share a canvas but scope history, creative memory, proposals and quote confirmations by user, canvas and thread. Older messages belong to the default thread. Users can search, rename and pin chats. Only the matching thread can use the canvas’s latest undo receipt.

**Canvas video prompt modes:** Raw (default) passes the resolved prompt through. Enhance, Cinematic and Director rewrite the outgoing video prompt via Canvas Assistant Gemini 3.8 Flash after approval with labeled first/last frames, model restrictions and exact-ID prompt guides. The original stays on the node. Scro covers inference. Failed rewrites use the job refund path. Draft finalization skips rewriting.

**Canvas prompt skills:** Assistant lookup and single-target standard writer submissions use exact catalog IDs for Kling 4.5 Preview, Seedance 2.5, Seedream 5.5 and Wan 3.0. Guide text counts toward writer input tokens. Seven other Pika Academy guides remain inactive.

**Canvas assistant review:** Gemini 3.8 Flash reviews sampled visual outputs (128 MiB video, 8 MiB image), compares media and breaks down shots. The execution confirmation can queue one read-only review of up to four new visual outputs while the conversation remains mounted. FFmpeg measures audio, with optional Gemini 3.8 Flash listening (32 MiB). Canvas edits verify committed deltas and supplied assertions. Saved history supports field-level restoration on explicit request. Local prompt guidance, Pexels/Pixabay/Unsplash search (`PEXELS_API_KEY`, `PIXABAY_API_KEY`, `UNSPLASH_ACCESS_KEY`) and Cloudflare screenshot analysis (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_BROWSER_API_TOKEN` plus Gemini 3.8 Flash) are separate from generation.

**Canvas assistant web:** Agent has four lookups per turn via Google AI Studio `gemini-3.8-flash` Google Search and URL Context (same Google keys as chat). `web_fetch` returns verified retrieval notes for current user links or search sources. Scro absorbs provider costs.

**Canvas assistant streaming:** A Server Action ReadableStream sends provisional text, actual tool starts and a terminal result. Only persisted edits reconcile the graph. Stop uses a separate Server Action keyed by user, canvas and turn ID. A persisted stop aborts ongoing model work and blocks graph/history writes in the same transaction. It cannot undo a committed turn or cancel a previously confirmed generation. The editable composer queues immutable drafts in tab memory, including mode, thread, context and attachments. Dispatch waits for the previous turn to finish applying. A failure pauses the queue for retry, editing or skipping. Leaving the chat pauses waiting turns, active work may finish, and reloading loses unsent drafts. Assistant chat and inspection do not debit user credits; confirmed node execution retains its existing charges. The assistant builds native scenes without Director planning. Video scenes use visible text writers (prefer compatible Gemini Flash), catalog-selected image/video nodes (scene defaults Seedream 5.5 / Seedance 2.5), optional Scro TTS and FFmpeg audio mux. Storyboard and other director chats stay on
Gemini `gemini-3.8-flash` (`DIRECTOR_MODEL`).

**Canvas GPT-6.3 Astra:** LLM Text includes `argolink:gpt-6.3-astra`, routed through ArgoLink Chat Completions with text and up to 8 images, text output, and the OpenAI logo. Standard supplier input/output rates are $2/$10 per million tokens; user rates $3.60/$18, or $7.20/$27 for the full request above 272K input tokens. No audio/video inputs or priority mode are exposed. Source: https://argolink.io/en/models/gpt-6.3-astra (2026-12-16).

**Canvas Kling 4.5 Preview:** `higgsfield:kling-video/v4.5-preview` uses Higgsfield submission and polling for new runs, including saved ArgoLink nodes. Existing ArgoLink jobs retain their provider. Full 1080p, 3–45 whole seconds (default 5), six fixed ratios for text, optional start/end frames (end requires start). With a start frame, omit the ratio and match that frame. No reference assets. Default 1080p and separate `finalize-draft` cost supplier $0.197/s, user $0.3546/s (×1.8). Optional 480p drafts cost supplier $0.049/s, user $0.0882/s. Only the original payer can confirm finalization of the current completed draft using its original duration and server-stored request ID. See `pipeline-models.md`.

**Canvas video review** supports 2–4 separately billed variations after total-cost confirmation, synchronized two-video comparison, and read-only Assistant review of sampled style continuity.

**Canvas Talking Head:** `scro:talking-head-clip` is a runnable Scro tool. Required character image on `startImage`, optional background on `image`, spoken transcript in prompt. When a background is wired, Scro-funded Gemini 3.8 Flash reads its key-light direction, intensity, slight ambient tint and shadows, and those notes go into the Nano Banana Pro first-frame prompt (`google:gemini-3-pro-image`, default 1K). The first frame keeps the original skin tone and clothing colors, keeps white fabric white, and only gently matches key-light direction, softness and a light ambient cast. Run then synthesizes ElevenLabs TTS and submits HeyGen Avatar 6 with that still and audio. Quote is the still + $0.02 TTS + Avatar 6 1080p seconds estimated from transcript length (5–120s). Motion templates live on this node; HeyGen Avatar IV / 6 / Turbo nodes no longer show the template dropdown. Walk & Talk asks the first frame for a full-body shot with visible feet.

**Canvas 8-bit Explainer:** `scro:pixel-explainer` is a planning card for 20/45/60/90s pixel explainers (1–4 scenes of four shots, 1–2 characters, one location, one object; default 20s 480p). Scro-funded Canvas Assistant Gemini 3.8 Flash writes the plan (12K input / 12K output tokens, one retry) or topic ideas, sharing the 4/minute limit plus 30 per user per UTC day. The plan lives in `toolParams.pixel`. Each priced click expands native nodes into a collapsed group through shared code in `src/service/canvas/core/pixel-explainer/`; later edits rerun only affected children and copies keep only the plan. Stage one: Nano Banana 3 1K sheets and frames, a reference-only GPT Image 2.6 Sunburst 2×2 storyboard, and `scro:tts` with `ttsTimings` storing measured length and captions in `outputMeta`. Stage two: Kling 4.5 Preview clips timed from measured narration (10–45s), optional Lyria music and one Sequence with arcade captions. `pixelReconcile` has Gemini translate the prompt and match the actual frames, falling back to the original. Sequence clips accept `gainDb`. Deploy the CPU worker before Web. See `pipeline-models.md`.

**Canvas Explainer Video:** `scro:explainer-video` in Motion Graphics plans an editable workflow on explicit Build, not a runnable job. One Scro-funded Canvas Assistant Gemini 3.8 Flash JSON request per build (4 builds/user/minute, 12K input / 4096 output tokens) creates validated narration and scene directions. Native HyperFrames or SVG Animation, ElevenLabs TTS and a captioned Sequence remain idle until run at their normal prices. Canvas TTS accepts ja/ko in addition to yue/zh/en. Legacy Directors remain readable but hidden from the toolbox. See `pipeline-models.md`.

**Canvas Motion Graphics:** SVG Image / Refine (PNG), SVG Animation / HyperFrames / UI Animation / Animated Chart / Kinetic Text (silent MP4 or transparent VP9 WebM). `scro:hyperframes` uses official HyperFrames 0.10.71 with a fixed HTML frame source. Install Node 22.19+, system ffmpeg/ffprobe and Chrome dependencies on the CPU worker; run `npx --no-install hyperframes browser ensure` as the worker user or set `PRODUCER_HEADLESS_SHELL_PATH`. No generic renderer fallback. HyperFrames offers Standard (default) and Motion Reel with 40–240 integer BPM (default 120). Fresh AI scenes snap to quarter beats and output frames; existing-scene edits retain timing. Silent output, unchanged duration/FPS and price. Scro Assistant Gemini 3.8 Flash generates validated scene JSON (16K input / 16,384 output), never executable code. AI scene keys are validated, sorted and merged at identical timestamps before compilation. Unsupported stroke reveals use opacity instead; invalid AI font names use sans-serif. Missing/invalid geometry can trigger one simplified scene regeneration at Scro's expense. Both planning and scene generation use low thinking, 120s total timeout, two transient SDK retries and no model fallback. Edited scenes and supported chart/text presets render without Gemini. Fixed user quote retains the $0.11392 scene allowance plus CPU budget even for deterministic renders (2K still $0.2123, 5s 720p $0.2231). Deploy Web + CPU worker with Sharp, FFmpeg, Blob and `GOOGLE_GENERATIVE_AI_API_KEY` or `GOOGLE_API_KEY`. See `pipeline-models.md`.

**Canvas GPT Image (2026-12-25):** ArgoLink per-image GPT Image 2 and 2.5/2.6 Flare and Sunburst via synchronous generations or edits with up to 16 ordered references. One auto-quality image, 1K/2K/4K, six ratios. Supplier $0.015/user $0.027 except 4K on 2 and 2.5 ($0.020/$0.036). No token SKUs. Web and CPU worker require `ARGOLINK_API_KEY`. See `pipeline-models.md`.

**Canvas image references:** Google, ArgoLink, OpenRouter and MiniMax image nodes with `refImages` accept optional source-keyed `toolParams.imageReferenceRoles` (one background, character, object, style). Execution numbers the prompt instructions in resolved wire order. Background lock is prompt guidance, not compositing. Shared image dispatch preserves 4:3. Pricing unchanged.

**Canvas Nano Banana 3:** `google:gemini-nano-banana-3` uses Google AI Studio `v1beta/models/gemini-nano-banana-3:generateContent` with `GOOGLE_GENERATIVE_AI_API_KEY`. Image nodes and image-model tools accept a required prompt and up to 14 reference images, with 1K/2K/4K output. Supplier prices are $0.0336/$0.0504/$0.1134 per still; user prices are $0.0605/$0.0907/$0.2041 (×1.8). Provider 8K, video input, transparency, masks, layers, SVG, upscaling, thinking and grounding controls are not exposed. Director defaults stay on Nano Banana 2.1. Sources: https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-3 and https://ai.google.dev/gemini-api/docs/image-generation (2026-12-17).

**Canvas Muse Video 2:** Stable node ID `openrouter:meta/muse-video-2` routes new jobs to ArgoLink `muse-video-2` via `/v1/videos/generations` (2026-12-24). Already queued or submitted OpenRouter jobs retain their provider. 720p, 4–30 whole seconds (default 5), six ratios, prompt required, up to 20 reference images and one audio with an image, native sound enabled. No fixed frames, video references, seed or edit/extend in Canvas. Supplier $0.00756/s. Fixed legacy retail $0.144/s ($0.72 for 5s), independent of the default markup. See `pipeline-models.md`.

**AI providers:** Google Gemini (storyboard director) · OpenRouter (image + clip
video) · MiniMax H3 (talking-head) · fal.ai (Scro Swap) · ArgoLink (Sand AI MAGI-2, canvas text) · Higgsfield (video gen) ·
AliCloud DashScope · ElevenLabs (voice cloning) · OpenAI (auxiliary)

## Repository layout

```
explainer-web/
├── src/
│   ├── app/           # Next.js App Router pages and API routes
│   ├── dao/           # MongoDB data-access layer (one file per collection)
│   ├── model/         # Plain types and Zod schemas
│   ├── service/       # Business logic grouped by domain (canvas, ffmpeg, worker, …)
│   │   └── mcp/       # MCP server: brief, reel-edit, wardrobe, character, generation, life tools
│   ├── presentation/  # Server Actions, shared components, and serializers
│   ├── types/         # Shared TypeScript type definitions
│   ├── util/          # Shared utilities
│   └── opencut/       # Embedded OpenCut video editor (excluded from root ESLint)
├── worker/
│   └── src/           # Standalone GPU/CPU background worker (Vast.ai)
├── scripts/           # Seed and migration scripts (run with tsx)
├── public/            # Static assets (images, videos, previews)
├── docs/              # Internal documentation
├── opencut/           # Separate Bun sub-project with its own AGENTS.md
└── experiments/       # Scratch work (excluded from tsconfig and ESLint)
```

The root TypeScript and ESLint configs exclude the top-level `opencut/` sub-project.

Key files: `next.config.ts` · `eslint.config.mjs` · `tsconfig.json` · `.env.example`

- `src/app/app/canvas/page.tsx` renders the dashboard and redirects legacy `?id=` links.
  `[id]/page.tsx` loads and serializes editor data for `canvas-workspace.tsx`.
  Use `canvas-href.ts` for links and `src/presentation/actions/canvas.ts` for authenticated Server Actions.
- Canvas services: `src/service/canvas/` contains shared `core/` and `catalog/`
  modules and server-side `use-cases/` and `execution/`. See `pipeline-models.md`
  for provider and model details.
- Infrastructure: `src/dao/mongo.ts` manages the MongoDB connection and
  `worker/src/index.ts` starts the background worker.

## Common commands

Use Node.js 22.19+ LTS (required by HyperFrames). Run from the repository root.

```bash
# Install from package-lock.json (npm install also works for dependency updates)
npm ci

# Dev server (webpack)
npm run dev

# Production build (webpack)
npm run build

# Serve the production build
npm start

# Lint
npm run lint

# App test suite
npx tsx --test 'src/**/*.test.ts' 'src/**/*.test.tsx'

# Single app test file
npx tsx --test src/util/app-url.test.ts

# Single named test (regex before file path)
npx tsx --test --test-name-pattern='^isPublicHttpUrl accepts' src/util/app-url.test.ts

# Worker tests
npm --prefix worker test

# Start the local worker and claim queued tasks
WORKER_QUEUE_ENABLED=1 npm run worker:start

# Deploy worker to Vast.ai
npm run worker:deploy

# Seed examples
npm run seed:styles
npm run seed:sound-effects

# Migration examples
npm run migrate:folders
npm run migrate:usd-credits

# More seed scripts: seed:academy, seed:director-previews, seed:character-looks,
# seed:life-templates, seed:text-styles, seed:editor-previews, seed:search-guides,
# seed:keyword-guides, seed:image-tips, seed:{halloween,christmas,new-year,lunar-new-year}-guides
# backfill:profiles — backfill character profile data
# comfy:gpu — list/stop/switch Vast GPU instances (its `use` subcommand can rent
#   and delete instances; not a harmless seed script)
```

The root `package.json` has no `test` script. App tests use `node:test` and are
co-located with source across `src/` as `*.test.ts` and `*.test.tsx`.

## Architecture notes

**Layered imports:** Prefer `app → presentation → service → dao → model`.
Both Canvas server pages call service use cases directly; see the scoped ESLint rules below.

- `src/model/` — keep data shapes independent of service, dao, and presentation
- `src/dao/` — MongoDB reads/writes; server-only
- `src/service/` — domain logic; AI provider calls originate here
- `src/presentation/` — Server Actions for App Router pages, shared components, and serializers
- `src/app/` — routes, pages, and browser-side canvas UI

**Separate worker process** (`worker/src/`): claims tasks from the MongoDB
`workerTasks` queue when `WORKER_QUEUE_ENABLED` is set to `true` or `1`. It runs a
two-lane loop — GPU concurrency (default 1) and CPU/API concurrency (default 6).
Deployed to a Vast.ai GPU box running ComfyUI. Detects local ComfyUI at
`http://127.0.0.1:8188` on startup; falls back to `COMFY_BASE_URL`. Calls back to
the web app via `WorkerApiClient` or directly via MongoDB.

**Auth:** Firebase (session cookie verified server-side via Firebase Admin SDK).
`clerkUserId` is a legacy field name in MongoDB documents — it stores the Firebase UID.
Client initialises Firebase Auth with `NEXT_PUBLIC_FIREBASE_*` vars; server uses
`FIREBASE_PROJECT_ID` / `FIREBASE_ADMIN_CLIENT_EMAIL` / `FIREBASE_ADMIN_PRIVATE_KEY`.

**Database:** `src/dao/mongo.ts` manages the native MongoDB client connection.
Collection operations usually live in `src/dao/`. One exception is
`src/service/canvas/collaboration/text-store.ts`, which updates `canvas_projects`
and `canvas_collaborative_text` in one transaction.
The worker task queue uses the `workerTasks` MongoDB collection. The worker
ensures its indexes at startup when the queue is enabled.

**Video pipeline:** Server-side reel concat via `ffmpeg-static`; client-side timeline
editor via `opencut-wasm` (sync WASM, `syncWebAssembly: true` in webpack config).
NVENC GPU encoding is auto-detected at worker startup.

**Real-time presence:** Ably PubSub (`@ably/pubsub-server` / `@ably/pubsub-device`)
powers canvas co-presence and graph-saved push. The server publishes via
`src/service/canvas/use-cases/notify-graph-saved.ts`; the client subscribes in
`use-canvas-presence.ts` (collaborator cursors) and `use-shared-canvas-refresh.ts`
(save/chat events trigger canvas refresh). Tokens are minted at
`src/app/api/canvas/[canvasId]/realtime-token/route.ts` (60-second, channel-scoped).
Gated by `CANVAS_REALTIME_ENABLED=1`, `CANVAS_REALTIME_NAMESPACE` and `ABLY_API_KEY`.

**MCP server:** `src/service/mcp/server.ts` exposes brief, reel-edit, wardrobe,
character, generation and life tools over the Model Context Protocol, served at
`src/presentation/api/mcp/route.ts` with `WebStandardStreamableHTTPServerTransport`
and API-key authentication.

`src/proxy.ts` redirects protected-page visitors without a session cookie to login
and passes language / referral cookies.

**Server Actions body limit:** 60 MB (frame annotations + brand video uploads).

## Code style & conventions

- TypeScript `strict: true` (`tsconfig.json`)
- Import alias: `@/` → `src/`
- ESLint: `eslint-config-next` core-web-vitals + TypeScript rules (`eslint.config.mjs`)
- **Layer boundary rules** enforced via `@typescript-eslint/no-restricted-imports`:
  - Canvas UI (`src/app/app/canvas/**/*.{ts,tsx}`, excluding server entries `page.tsx`, `[id]/page.tsx` and
    `*.test.ts`) blocks value imports from `@/dao` and its modules, `mongodb`,
    `node:*`, and `@/service/canvas/{execution,use-cases,legacy}/*`. Type-only
    imports are allowed.
  - TypeScript files in `src/service/canvas/core/` and `catalog/` follow the same
    restriction and allow type-only imports. `*.test.ts` files are excluded.
  - The model rule applies only to `src/model/canvas*.ts` (excluding `*.test.ts`)
    and blocks both value and type imports from `@/service/*`, `@/dao`, `@/dao/*`, and `@/presentation/*`.
- Seed and migration scripts use `tsx` with no compile step
- Server-only modules: anything that reaches MongoDB, Node APIs, or paid providers

## Environment setup

Copy `.env.example` to `.env.local`. Populate the Firebase client and server
variables from the table below. The template still lists legacy Clerk variables
and omits the current Firebase settings.

| Variable | Purpose |
|---|---|
| `MONGODB_URI` / `MONGODB_DB` | MongoDB connection (default DB: `explainer-db`) |
| `NEXT_PUBLIC_FIREBASE_API_KEY` / `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` / `NEXT_PUBLIC_FIREBASE_PROJECT_ID` / `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase client auth (browser) |
| `FIREBASE_PROJECT_ID` / `FIREBASE_ADMIN_CLIENT_EMAIL` / `FIREBASE_ADMIN_PRIVATE_KEY` | Firebase Admin SDK (server session verification) |
| `STRIPE_SECRET_KEY` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` / `STRIPE_WEBHOOK_SECRET` | Stripe billing |
| `STRIPE_PRICE_STARTER` / `_PRO` / `_STUDIO` / `_SCALE` | Subscription price IDs |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI Studio: Scro Assistant and Gemini storyboard director |
| `GOOGLE_API_KEY` | Gemini image generation (Nano Banana Pro stills) |
| `OPENROUTER_API_KEY` / `OPENROUTER_WEBHOOK_SECRET` | Image + clip video generation |
| `MINIMAX_API_KEY` | Talking-head clip generation (MiniMax H3) |
| `FAL_KEY` | Scro Swap — fal.ai SAM 3 |
| `ARGOLINK_API_KEY` / `ARGOLINK_WEBHOOK_SECRET` | API key: text models, Seedance and MAGI-2; webhook secret: generation callbacks |
| `HF_API_KEY_ID` / `HF_API_KEY_SECRET` / `HF_CREDENTIALS` / `HF_WEBHOOK_SECRET` | Higgsfield |
| `ALICLOUD_API_KEY` | DashScope image + clip (overrides Higgsfield when set) |
| `ELEVENLABS_API_KEY` | Voice cloning |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob storage |
| `ABLY_API_KEY` | Ably PubSub — canvas real-time presence and notifications |
| `CANVAS_REALTIME_ENABLED` | Set to `1` to enable canvas real-time features |
| `CANVAS_REALTIME_NAMESPACE` | Ably channel namespace for canvas real-time |
| `COMFY_BASE_URL` / `COMFY_API_KEY` | Self-hosted ComfyUI endpoint |
| `VAST_API_KEY` | Provision Vast.ai GPU worker box |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | SendLayer SMTP (finish-mail) |
| `OPENAI_API_KEY` | OpenAI (auxiliary) |
| `FREESOUND_CLIENT_ID` / `FREESOUND_CLIENT_SECRET` | Freesound OAuth |
| `NEXT_PUBLIC_APP_URL` | App base URL (e.g. `http://localhost:3000`) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics |
| `DIRECTOR_MODEL` / `END_SCENE_MODEL` | AI model overrides (default: `gemini-3.8-flash`) |
| `VIDEO_GENERATION_RESOLUTION` | Clip resolution — `720p` / `1080p` / `2K` (default `720p`) |

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
