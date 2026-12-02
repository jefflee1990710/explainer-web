# AGENTS.md

## Project overview

Scro (scro.io) is an AI-powered explainer-video and canvas studio. Users script,
storyboard, generate characters, produce clip videos, and assemble reels inside a
Next.js web app backed by MongoDB.

**Stack:** Next.js 16.3.5 (App Router, webpack mode) · React 19 · TypeScript 5
strict · MongoDB (native driver, no ORM) · Tailwind CSS v4 · Zustand · Zod ·
Vercel Blob · Firebase (auth) · Stripe (billing) · FFmpeg · opencut-wasm

**Sequence B-roll:** After confirmation, the timeline submits two 1K Google image nodes, preferring Nano Banana 2.1 and falling back to an available Google image model from the catalog. A 4:5 sequence requests 3:4 candidates and crops the selected overlay to cover the output frame.

**Talking Head Canvas:** The Seedream opening still uses the first 8 distinct reference images in input order.

**Canvas media inputs:** HeyGen Video supports text and optional image, audio and video references. Google Nano Banana 2 Lite uses 1K. Google Omni accepts up to 15 seconds with one frame and up to 10 seconds with both start and end frames.

**Seed model routing:** Seedream images and Seedance videos prefer ArgoLink (`ARGOLINK_API_KEY`), including saved OpenRouter canvas model IDs. Same-model OpenRouter fallback requires `OPENROUTER_API_KEY` and the exact catalog intersection: Seedream 5.0 Pro / 5.0 Flash / 5.5 and Seedance 2.0 / Fast / Mini / 2.5 / 2.5 Flash. Only pre-accept HTTP 429 or explicit service-unavailable 502/503/504 can fall back once; never validation/moderation/auth/billing failures, ambiguous timeouts/network failures, responses with acceptance evidence, or polls. Fallback rebuilds the original input against OpenRouter's original catalog (not ArgoLink adaptive-frame transforms); actual provider status URLs remain authoritative. MAGI-2 and other single-provider models never fall back; no non-Seed dual-listed media route was found. User pricing is unchanged; fallback supplier cost follows the matching OpenRouter catalog. Verified 2026-12-02 model pages list Seedream 5.0 Pro / 5.0 Flash / 5.5 with 1K/2K, 11 ratios, up to 8 references, and one output per app request. Old Lite / 4.5 IDs remain readable but unavailable. Saved Seedream 4K requests fall back to 2K. Seedance 2.0 / Fast / Mini accept 4–15s and 9 image / 3 video / 3 audio references (15 total); 2.5 accepts 4–30s and 30/10/10 (50 total); 2.5 Flash accepts 4–30s and 10/5/5 (20 total). Base 2.0 and 2.5 support 480p/720p/1080p/4K, Fast/Mini/2.5 Flash support 480p/720p. Frame mode excludes all reference assets, requires a first frame for an end frame, and forces adaptive aspect ratio on 2.5 / 2.5 Flash. Audio-only references require 2.5. Canvas currently exposes one video and one audio reference. Provider edit/extend modes are not exposed. Seedance uses ArgoLink polling; saved OpenRouter jobs retain their original polling URLs. See `pipeline-models.md` for verified sources, prices and media limitations.

**AI providers:** Google Gemini (storyboard director) · OpenRouter (image + clip
video) · MiniMax H3 (talking-head) · fal.ai (Scro Swap) · ArgoLink / Sand AI
MAGI-2 (canvas) · Higgsfield (video gen) · AliCloud DashScope · ElevenLabs
(voice cloning) · OpenAI (auxiliary)

## Repository layout

```
explainer-web/
├── src/
│   ├── app/           # Next.js App Router pages and API routes
│   ├── dao/           # MongoDB data-access layer (one file per collection)
│   ├── model/         # Plain types and Zod schemas — no imports from other layers
│   ├── service/       # Business logic grouped by domain (canvas, ffmpeg, worker, …)
│   ├── presentation/  # Next.js Server Actions (bridge between app/ and service/)
│   ├── types/         # Shared TypeScript type definitions
│   ├── util/          # Shared utilities
│   └── opencut/       # OpenCut WASM video-editor integration stubs
├── worker/
│   └── src/           # Standalone GPU/CPU background worker (Vast.ai)
├── scripts/           # Seed and migration scripts (run with tsx)
├── public/            # Static assets (images, videos, previews)
├── docs/              # Internal documentation
├── opencut/           # OpenCut sub-project (excluded from tsconfig and ESLint)
└── experiments/       # Scratch work (excluded from tsconfig and ESLint)
```

Key files: `next.config.ts` · `eslint.config.mjs` · `tsconfig.json` · `.env.example`

## Common commands

```bash
# Install
npm install

# Dev server
npm run dev

# Production build (the `run` is required)
npm run build

# Lint
npm run lint

# Start background worker locally
npm run worker:start

# Deploy worker to Vast.ai
npm run worker:deploy

# Seed examples
npm run seed:styles
npm run seed:sound-effects

# Migration examples
npm run migrate:folders
npm run migrate:usd-credits
```

No test runner script is defined in `package.json`. Test files (`*.test.ts`) sit
alongside source files in `src/service/` and `src/app/` and are run directly with
Node or tsx.

## Architecture notes

**Layered imports** (allowed direction: `app → presentation → service → dao → model`):

- `src/model/` — pure data shapes; must not import from service, dao, or presentation
- `src/dao/` — MongoDB reads/writes; server-only
- `src/service/` — domain logic; AI provider calls originate here
- `src/presentation/` — Server Actions consumed by App Router pages
- `src/app/` — routes, pages, and browser-side canvas UI

**Separate worker process** (`worker/src/`): polls MongoDB `worker-tasks` and runs a
two-lane loop — GPU concurrency (default 1) and CPU/API concurrency (default 6).
Deployed to a Vast.ai GPU box running ComfyUI. Detects local ComfyUI at
`http://127.0.0.1:8188` on startup; falls back to `COMFY_BASE_URL`. Calls back to
the web app via `WorkerApiClient` or directly via MongoDB.

**Auth:** Firebase (session cookie verified server-side via Firebase Admin SDK).
`clerkUserId` is a legacy field name in MongoDB documents — it stores the Firebase UID.
Client initialises Firebase Auth with `NEXT_PUBLIC_FIREBASE_*` vars; server uses
`FIREBASE_PROJECT_ID` / `FIREBASE_ADMIN_CLIENT_EMAIL` / `FIREBASE_ADMIN_PRIVATE_KEY`.

**Database:** MongoDB via native driver. All collections accessed through `src/dao/`.
Worker task queue is a MongoDB collection (`worker-tasks`); indexes are ensured at
worker startup.

**Video pipeline:** Server-side reel concat via `ffmpeg-static`; client-side timeline
editor via `opencut-wasm` (sync WASM, `syncWebAssembly: true` in webpack config).
NVENC GPU encoding is auto-detected at worker startup.

**Server Actions body limit:** 60 MB (frame annotations + brand video uploads).

## Code style & conventions

- TypeScript `strict: true` (`tsconfig.json`)
- Import alias: `@/` → `src/`
- ESLint: `eslint-config-next` core-web-vitals + TypeScript rules (`eslint.config.mjs`)
- **Layer boundary rules** enforced via `no-restricted-imports`:
  - Canvas UI (`src/app/app/canvas/**`) must not import `@/dao`, `mongodb`, `node:*`,
    or `@/service/canvas/{execution,use-cases,legacy}/**`
  - `src/service/canvas/core/` and `catalog/` carry the same restriction (pure modules)
  - `src/model/` must not import from `@/service`, `@/dao`, or `@/presentation`
- Seed and migration scripts use `tsx` with no compile step
- Server-only modules: anything that reaches MongoDB, Node APIs, or paid providers

## Environment setup

Copy `.env.example` to `.env.local`.

| Variable | Purpose |
|---|---|
| `MONGODB_URI` / `MONGODB_DB` | MongoDB connection (default DB: `explainer-db`) |
| `NEXT_PUBLIC_FIREBASE_API_KEY` / `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` / `NEXT_PUBLIC_FIREBASE_PROJECT_ID` / `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase client auth (browser) |
| `FIREBASE_PROJECT_ID` / `FIREBASE_ADMIN_CLIENT_EMAIL` / `FIREBASE_ADMIN_PRIVATE_KEY` | Firebase Admin SDK (server session verification) |
| `STRIPE_SECRET_KEY` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` / `STRIPE_WEBHOOK_SECRET` | Stripe billing |
| `STRIPE_PRICE_STARTER` / `_PRO` / `_STUDIO` / `_SCALE` | Subscription price IDs |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini storyboard director |
| `GOOGLE_API_KEY` | Gemini image generation (Nano Banana Pro stills) |
| `OPENROUTER_API_KEY` / `OPENROUTER_WEBHOOK_SECRET` | Image + clip video generation |
| `MINIMAX_API_KEY` | Talking-head clip generation (MiniMax H3) |
| `FAL_KEY` | Scro Swap — fal.ai SAM 3 |
| `ARGOLINK_API_KEY` / `ARGOLINK_WEBHOOK_SECRET` | Sand AI MAGI-2 canvas generation |
| `HF_API_KEY_ID` / `HF_API_KEY_SECRET` / `HF_CREDENTIALS` / `HF_WEBHOOK_SECRET` | Higgsfield |
| `ALICLOUD_API_KEY` | DashScope image + clip (overrides Higgsfield when set) |
| `ELEVENLABS_API_KEY` | Voice cloning |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob storage |
| `COMFY_BASE_URL` / `COMFY_API_KEY` | Self-hosted ComfyUI endpoint |
| `VAST_API_KEY` | Provision Vast.ai GPU worker box |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | SendLayer SMTP (finish-mail) |
| `OPENAI_API_KEY` | OpenAI (auxiliary) |
| `FREESOUND_CLIENT_ID` / `FREESOUND_CLIENT_SECRET` | Freesound OAuth |
| `NEXT_PUBLIC_APP_URL` | App base URL (e.g. `http://localhost:3000`) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics |
| `DIRECTOR_MODEL` / `END_SCENE_MODEL` | AI model overrides (default: `gemini-3.8-flash`) |
| `VIDEO_GENERATION_RESOLUTION` | Clip resolution — `720p` / `1080p` / `2K` (default `720p`) |
