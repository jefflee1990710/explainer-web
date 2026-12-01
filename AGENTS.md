<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AGENTS.md

## Project Overview

Scro is an AI video creation studio centered on a visual node canvas: users plan explainer and talking-head videos, generate media, edit clips, and assemble outputs. It uses Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Zustand and XYFlow; server workflows use MongoDB, Firebase Auth, Stripe, Vercel Blob, external AI providers, FFmpeg, and a separate Vast.ai task worker. The root README is still the create-next-app template; use code and the references below for product behavior.

## Common Commands

```sh
npm ci
npm run dev                         # Next.js with Webpack
npm run build                       # Next.js with Webpack
npm run start                       # serve a production build
npx tsc --noEmit
npx eslint src/                     # or npx eslint src/path/to/file.ts
npx tsx --test 'src/**/*.test.ts'   # all application unit tests
npx tsx --test src/path/to/file.test.ts
npx tsx --test worker/src/runner.test.ts  # worker test
npm run worker:start                # background worker; requires its environment
```

There is no root `npm test` script. Tests use `node:test` and `node:assert/strict` via `tsx`; avoid live paid-provider requests in unit tests (test pure logic or inject/mock `fetch`). Prefer `npx eslint src/` over bare `npm run lint` when unrelated local directories are present.

## Directory Layout

- `src/app/` — App Router pages and small API entrypoints; API routes generally re-export implementations from `src/presentation/api/`.
- `src/presentation/` — UI components, studio shell, Server Action wrappers, API handlers and public DTO serialization.
- `src/service/` — business workflows, provider integrations, director planning, generation queue, billing and auth.
- `src/service/canvas/` — `core/` pure graph rules, `catalog/` model/pricing specs, `directors/` plans, `execution/` providers and jobs, `use-cases/` orchestration, `legacy/` migrations.
- `src/service/canvas-agent/` — canvas chat assistant and its graph-editing tools.
- `src/dao/` and `src/model/` — MongoDB collection accessors versus types and Zod schemas.
- `src/opencut/` and `opencut/` — vendored editor code and upstream reference; bridge logic is in `src/opencut/embed/` and `src/service/opencut/`.
- `worker/` — standalone Vast.ai background task worker; `scripts/` contains seed, backfill and migration CLIs.

## Code Style & Conventions

- TypeScript is strict (`tsconfig.json`), `@/*` maps to `src/*`; existing files use double quotes, semicolons, named exports for reusable components and `*.test.ts` beside implementation. Client components explicitly start with `"use client"`; server pages/actions use async functions.
- Canvas browser code and canvas `core/` / `catalog/` cannot value-import MongoDB, `node:*`, or canvas server execution/use-case/legacy modules. Type-only imports are allowed; `eslint.config.mjs` enforces these boundaries. Keep `src/model/canvas*.ts` independent of service, DAO and presentation.
- Use `@/dao` for collection access in application code. Naming is historical: model `Folder` lives in MongoDB `projects`, while model `Project` means a video in `videos` (its `projectId` references its parent folder).
- Auth is Firebase, despite legacy `clerkUserId` fields/helpers that store and return Firebase UIDs. Browser auth uses Firebase session cookies and `src/proxy.ts`; API v1/MCP uses bearer tokens or MCP keys.
- Director prompt rules are isolated: `src/service/director/rules/<director-slug>.ts` contains each director's own rules. Change the relevant director file rather than sharing prompt blocks between directors.
- When changing director pipelines, models, TTS/alignment, resolution or postprocessing, update `pipeline-models.md` alongside the code. Persist media in Vercel Blob rather than storing large `data:` URLs in MongoDB.
- `next.config.ts` requires Webpack for synchronous `opencut-wasm` and editor aliases: keep `--webpack` in dev/build scripts. `opencut/` is excluded from typecheck; vendored editor code is excluded from lint.

## Important Files

- `pipeline-models.md` — detailed model, provider, pricing and director-pipeline reference; check relevant implementation before treating individual values as current.
- `next.config.ts` — Webpack/WASM support, Whisper/transformer stubs for OpenCut (`onnxruntime-node` → empty module, `@huggingface/transformers` → stub so local Whisper is never bundled), server externals, server action limit (60 MB), and `outputFileTracingExcludes` that keeps marketing assets out of serverless traces (this is what makes "Deploying outputs" dominate Vercel build time).
- `eslint.config.mjs`, `tsconfig.json` — layer import restrictions, ignores, strictness and aliases.
- `src/proxy.ts`, `src/service/auth.ts`, `src/service/api/auth.ts` — web session and API authentication paths.
- `src/dao/mongo.ts`, `src/dao/projects.ts`, `src/dao/videos.ts` — database connection and the folder/video naming distinction.
- `src/service/canvas/core/graph.ts`, `src/service/canvas/catalog/model-catalog.ts`, `src/service/canvas/execution/executor.ts` — node graph, available models and billed execution.
- `src/service/generation/task-runner.ts`, `vercel.json`, `worker/src/index.ts` — persisted jobs, minute cron schedules and background worker.
- `.env.example` — environment variable inventory; some legacy Clerk comments/keys remain although runtime auth is Firebase.
