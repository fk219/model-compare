# ModelCompare

> Pick two models. A third judge keeps score.

[![Live demo](https://img.shields.io/badge/live-modelcompare.furqankhan.dev-2ea44f?style=flat-square)](https://modelcompare.furqankhan.dev)
[![Portfolio](https://img.shields.io/badge/portfolio-furqankhan.dev-111111?style=flat-square)](https://furqankhan.dev)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

ModelCompare is a head-to-head arena for language models. Two chosen models answer the same prompt in parallel, then a fixed judge scores both answers out of ten and explains each score. The winner is derived from those scores. Finished bouts are stored so a global card can show standings across visitors, and the answers stream in token by token while the bout runs. Part of [Furqan Khan's portfolio](https://furqankhan.dev).

## Review this project

- [Case study](docs/case-study.md): the judge-as-separate-role design, provider resilience, and trade-offs.
- [Architecture](docs/architecture.svg): arena, cache, providers, circuit breakers, and the read models.
- [90-second walkthrough](docs/walkthrough.md): the exact arena path and what to say.
- [Security and performance pass](docs/security-performance.md): rate limits, prompt caps, circuit breakers, and metrics.
- [CI](https://github.com/fk219/model-compare/actions/workflows/ci.yml): 51 API tests plus web Playwright flows.

**Live:** https://modelcompare.furqankhan.dev · **Source:** https://github.com/fk219/model-compare · **Case study:** https://furqankhan.dev

![ModelCompare arena](docs/preview.png)

![ModelCompare judges' scorecard](docs/battle.png)

![Answers streaming into the live bout](docs/streaming.png)

![The global card with persisted standings](docs/global-card.png)

## What it is

The app turns one prompt into a bout. Fighter A and Fighter B answer the same question. The judge produces a score from 0 to 10 for each corner and written reasoning for both; the winner is computed from the scores. The result is shown as a split duel with a judges' scorecard and can be shared as a read-only report, exported as Markdown, or kept on a local fight card.

There are still no accounts. The local fight card and the selected pair live in `localStorage`, and a shared report lives entirely in the URL. The global card is the server-side read model: it aggregates stored bouts by model and lists recent bout metadata, never prompt text.

## The signature idea

The judge is a separate role from the fighters. Both answers are generated in parallel, then one judge call evaluates them against the prompt. The judge is fixed to `openai/gpt-4o-mini` when OpenRouter is configured, independent of the selected pair, so changing fighters does not change how scoring works. That model is also the first catalog entry, so a bout can use the same model as one fighter and as the judge; the calls and roles are still separate.

The OpenRouter path asks for structured output through a zod schema. If the judge model rejects structured output or tool calling, the judge retries once with a JSON-only prompt and the reply is parsed defensively. The winner is derived from the two scores, not invented by the judge, so ties and older reports stay consistent.

## What works

**The arena**

- Two labelled selectors, Fighter A and Fighter B, backed by the catalog and grouped by provider. The pair is saved in `localStorage` and restored on reload.
- Both answers stream into the live view over server-sent events. A failed stream falls back to the JSON route.
- A same-model guard disables the send button and explains why when both selectors point at the same fighter.
- A judges' scorecard with both scores, written reasoning per corner, a winner ribbon and a compact verdict line taken from the judge's own feedback.
- Ties are supported and displayed as a draw.
- A failed battle shows a dismissible banner with a Retry action. Rate limits, timeouts and an open provider circuit get specific messages.
- On a sleeping free-tier API, the client pings `/health` with a 90-second wake budget, shows a "waking the arena" state with the prompt queued, and exposes a Retry button if the catalog still fails.

**The global card**

- Every finished bout is stored in MongoDB with its prompt, answers, verdict, latency, token counts and timestamp. Records expire after 180 days.
- `GET /api/leaderboard` aggregates wins, losses, ties, win rate, average score, average latency and tokens per model.
- `GET /api/battles` returns recent bout metadata without prompts or answers.
- The **Global card** panel shows standings, totals and the latest bouts. It labels whether it is reading the persistent store or the in-memory fallback.
- A repeated prompt and pair is served from the shared MongoDB response cache, so another instance or a restart still sees it. Without MongoDB the process cache is used. A cache hit does not create a second record or double-count the leaderboard.

**Resilience and operations**

- Provider calls retry on 429, 5xx and network errors with exponential backoff and jitter.
- A per-provider circuit breaker opens after five consecutive failures for thirty seconds; while open, the API returns 503 or an SSE `error` event instead of hammering the provider.
- Per-call latency, attempts, input/output tokens and cost. Provider-reported cost wins; when it is missing, the API estimates from OpenRouter's public per-token price list and marks unknown models as `null`.
- `/health/ready` pings MongoDB and reports `degraded: true` when the API is running on the memory fallback.
- `/api/metrics` exposes uptime, mode, store, cache size, breaker states and p50/p95 bout latency.
- Every response carries a request id and one structured log line.

**Reports and history**

- One-click sharing packs the prompt, model labels, both answers, scores, reasoning, winner and date into a compressed `#b=<payload>` URL with `lz-string`.
- Opening a share link mounts a read-only report with no fight card, composer or `localStorage` write, plus a **Run your own battle** path back to the arena.
- Corrupt or oversized reports show a friendly error. Reports above the 16,000-character encoded limit are rejected with a pointer to export.
- Markdown export downloads the prompt, model labels, both answers, scores, judge reasoning, verdict and winner.
- A local fight card keeps numbered bouts with timestamps, restores the last active bout and shows a personal record: total bouts, wins per corner, draws and average score per corner.
- Starter prompts fill the empty state, each answer can be copied, and fenced code in answers is rendered as code.

**Interface and limits**

- Broadcast-style layout: fight-card rail, prompt card, split duel with a VS seam and a judges' scorecard.
- Responsive from 320 px up, with visible focus states and `prefers-reduced-motion` support.
- `Enter` sends; `Shift` + `Enter` adds a line.
- Prompt cap of 2,000 characters, enforced on client and server.
- Per-IP limits of 6 requests per minute and 40 per hour, enforced through MongoDB when the shared store is active so the windows hold across API instances.
- A 60-second upstream timeout, a 16 KB JSON body cap, and a 30-minute response cache keyed by trimmed prompt, fighter pair and mode. MongoDB is the shared cache; without it the API falls back to a 100-entry process LRU.
- `helmet` headers, CORS restricted to the production app plus localhost, and duplicate-pair resolution on the server.

## Judge evaluation

`npm run eval:judge` re-judges stored battles with the two answers swapped. The latest run on four real fallback-mode battles:

| Metric | Result |
|---|---:|
| Winner agreement after swap | 100% (4/4) |
| Mean absolute score change | 0.50 points |
| Judge picked the first-position answer | 50% of 8 judgments |
| Average swapped-judge latency | 1,500 ms |

The full table and caveats are in [`docs/judge-evaluation.md`](docs/judge-evaluation.md). This is a position-bias and score-stability check, not a benchmark of answer quality. The sample is small, and the first judgment is the verdict stored when the battle ran.

## Model catalog

| Label | OpenRouter ID | Provider |
|---|---|---|
| GPT-4o-mini | `openai/gpt-4o-mini` | OpenAI |
| Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | Anthropic |
| Gemini 3.8 Flash | `google/gemini-3.8-flash` | Google |
| Llama 3.1 70B Instruct | `meta-llama/llama-3.1-70b-instruct` | Meta |
| Mistral Large | `mistralai/mistral-large` | Mistral AI |
| DeepSeek V3 | `deepseek/deepseek-chat` | DeepSeek |

The catalog is defined in `backend/src/ai/models.ts`. IDs and labels were checked against OpenRouter's live model list on 24 November 2026. The default pair is GPT-4o-mini and Claude Sonnet 5.5.

Only catalog IDs are accepted. A missing or unknown `modelA` or `modelB` falls back to the default pair instead of returning a 400. If both corners resolve to the same ID, the API moves Fighter B to the first different catalog entry.

Without `OPENROUTER_API_KEY`, the arena ignores the requested pair and fights with Cohere and Groq. `/api/models` reports `mode: "fallback"`, returns those two entries and includes a notice; the frontend locks the selectors to that demo pair. The deployed API is in this mode.

## Tech stack in detail

| Layer | Technology | What it does here |
|---|---|---|
| Web client | React 19, Vite 8 | Arena, streaming view, shared report, legal pages and local history |
| Styling | Tailwind CSS 4 plus a custom CSS system | Broadcast layout, fight-card rail, responsive duel and scorecard |
| API | Node.js 22, Express 5, TypeScript 7, `tsx` | Typed REST API, SSE endpoint, health and metrics |
| Orchestration | Explicit async orchestrator | Two parallel corners, then a judge, with per-call telemetry |
| Providers | `@langchain/openai`, `@langchain/cohere`, `@langchain/groq` | OpenRouter through an OpenAI-compatible client; Cohere and Groq fallback |
| Persistence | MongoDB Atlas, official `mongodb` driver | Battle records, TTL retention, leaderboard aggregation |
| Streaming | Server-sent events over POST | Token events, corner completion, judge phase, done |
| Resilience | Custom retry and circuit breaker | Bounded provider retries and fast failure while a provider cools down |
| Validation | zod v4 | Structured judge output and defensive JSON fallback parsing |
| Caching and limits | MongoDB TTL cache, Mongo-backed `express-rate-limit` store | Shared response reuse and per-IP minute/hour limits across API instances, with process-local fallbacks |
| Hardening | `helmet`, CORS allowlist, compression | Headers, origin checks and a 16 KB body cap |
| Tests | Node test runner, Playwright | 51 API/logic tests, browser E2E, Docker smoke test |
| Hosting | Vercel, Render | Static web app and API service |

## Architecture

The React client runs on Vercel and calls the Render API directly. Express resolves the requested pair against the curated catalog, validates the prompt, checks the shared cache and runs the battle inside a 60-second timeout. The orchestrator launches both model calls in parallel with retry and breaker protection; the judge runs after both answers return. A finished bout is written to MongoDB and the cache, then returned. A cached battle is returned without a provider call and marked `cached: true`.

The streaming route uses the same orchestration but consumes each provider's token stream, emitting `start`, `token`, `corner`, `judge` and `done` events. The client renders the tokens as they arrive. A failed stream falls back to the JSON route.

```
React client (Vercel)
      |  GET  /api/models, /api/leaderboard, /api/battles
      |  POST /api/invoke            JSON bout
      |  POST /api/battle/stream     POST + SSE
      v
Express API (Render)
      |-- helmet, CORS, JSON cap, request id
      |-- per-IP limits: 6/min, 40/hour (Mongo-backed when available)
      |-- prompt validation: 2,000 characters
      |-- shared TTL cache: 30 min (process LRU fallback)
      |-- 60 s timeout guard
      v
Battle orchestrator
   |-- corner A --> provider (retry + breaker) --|
   |-- corner B --> provider (retry + breaker) --| parallel
   `-- judge    --> fixed judge model
      |
      v
{ result, metrics: latency / tokens / cost / attempts }
      |
      +--> MongoDB Atlas (battles, 180-day TTL)
      `--> leaderboard aggregation -> global card
```

```
backend/
  server.ts                     Express bootstrap, store init, graceful shutdown
  src/app.ts                    Routes, SSE, cache, persistence boundary
  src/ai/arena.ts               Battle and streaming orchestration
  src/ai/corners.ts             Fighter calls with retry, breaker and telemetry
  src/ai/judge.runner.ts        Judge calls, structured-output fallback
  src/ai/judge.ts               Judge schema, prompts, parser, winner logic
  src/ai/models.ts              Catalog and pair resolution
  src/ai/models.ai.ts           Provider clients
  src/arena/types.ts            Battle, metric and leaderboard types
  src/data/mongoStore.ts        Durable store, indexes, TTL, aggregation
  src/data/memoryStore.ts       Same interface without durability
  src/data/aggregate.ts         Pure leaderboard and summary builders
  src/lib/resilience.ts         Retry policy and circuit breaker
  src/lib/telemetry.ts          Usage extraction and token estimates
  src/lib/sse.ts                SSE channel with heartbeat
  src/arena/cache.ts           Cached battle and shared cache contract
  src/data/mongoCache.ts       MongoDB TTL response cache
  src/data/memoryCache.ts      Process LRU cache for tests and fallback
  src/data/mongoRateLimitStore.ts  Shared per-IP counters
  src/data/shared.ts           Chooses shared or process-local dependencies
  src/lib/lruCache.ts          Bounded LRU used by the memory cache
  src/lib/prompt.ts            2,000-character validation and cache keys
  src/lib/rateLimit.ts         Per-IP minute and hour limiters
  scripts/seed-battles.ts      Real curated bouts for the global card
  scripts/evaluate-judge.ts    Swapped-position judge evaluation
  scripts/load-shared.ts       Shared-cache load harness
  scripts/e2e-server.ts        Mock API for Playwright
  src/**/*.test.ts             51 tests for logic, cache, store, routes and SSE
  Dockerfile                    Runtime image
frontend/
  src/app/App.jsx               Arena, privacy and terms path guard
  src/app/App.css               Tokens, broadcast layout, global card
  src/features/chat/
    page/ChatPage.jsx           Arena state, streaming, selection and history
    page/SharedReportPage.jsx   Read-only shared report
    components/                 Fight card, picker, duel, scorecard, live bout, global card
    lib/                        Battles, models, sharing, reports, stats, limits
    services/chat.api.js        JSON and SSE clients
  e2e/arena.spec.js             Browser streaming and global-card test
  playwright.config.js          Two web servers, Chromium
docs/
  architecture.md runbook.md openapi.yaml judge-evaluation.md
  adr/                          Orchestrator, persistence, streaming decisions
  preview.png battle.png
.github/workflows/ci.yml        API tests, web build, Playwright, Docker
```

## Run it locally

Prerequisites: Node.js 22 (see `.nvmrc`) and npm. Configure either `OPENROUTER_API_KEY`, or both `COHERE_API_KEY` and `GROQ_API_KEY` for fallback mode. `MONGODB_URI` is optional locally; without it the API uses the in-memory store.

```bash
# API
cd backend
npm install
cp .env.example .env         # add a provider key; optionally MONGODB_URI
npm run dev                  # http://localhost:3000

# Web
cd ../frontend
npm install
cp .env.example .env.local   # VITE_API_URL=http://localhost:3000
npm run dev                  # http://localhost:5173
```

The frontend has no Vite proxy. Without `VITE_API_URL`, it calls the deployed Render API. The `.env.example` value points local development at `http://localhost:3000`.

On PowerShell, replace `cp` with `Copy-Item`.

### Environment variables

| Name | Required | Purpose |
|---|---|---|
| `PORT` | No | API port; defaults to `3000` |
| `NODE_ENV` | No | `production` refuses mock providers |
| `OPENROUTER_API_KEY` | No | Primary switch; when set, fighters and judge use OpenRouter |
| `OPENROUTER_BASE_URL` | No | OpenRouter base URL; defaults to `https://openrouter.ai/api/v1` |
| `OPENROUTER_HTTP_REFERER` | No | Attribution header; defaults to the production app URL |
| `OPENROUTER_APP_TITLE` | No | Attribution title; defaults to `ModelCompare` |
| `COHERE_API_KEY` | No | Fallback red corner when OpenRouter is not configured |
| `GROQ_API_KEY` | No | Fallback blue corner and fallback judge |
| `MONGODB_URI` | Deployed | Battle persistence; memory store when absent |
| `MONGODB_DB` | No | Database name; defaults to `modelcompare` |
| `GOOGLE_API_KEY` | No | Optional Gemini client, not on the main path |
| `MISTRALAI_API_KEY` | No | Optional Mistral client, not on the main path |
| `CORS_ORIGINS` | No | Comma-separated allowed origins |
| `VITE_API_URL` | No | Frontend API origin; defaults to the deployed Render API |
| `ARENA_MOCK` | Tests only | `1` enables deterministic providers outside production |

No account is required to use the UI. A battle needs a provider key on the API; without one, `/api/invoke` returns a 500 with the missing-key message from the fallback client.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | API status and process uptime |
| `GET` | `/health/ready` | Store readiness and latency |
| `GET` | `/api/models` | Catalog, default pair and active `mode` |
| `GET` | `/api/leaderboard` | Aggregated standings from stored battles |
| `GET` | `/api/battles` | Recent bout metadata, no prompts or answers |
| `GET` | `/api/metrics` | Uptime, cache, breaker states and latency percentiles |
| `POST` | `/api/invoke` | Run one battle and persist it |
| `POST` | `/api/battle/stream` | Run one battle with SSE token events |

`GET /api/models` returns `mode: "openrouter"` with all six entries when the key is present, or `mode: "fallback"` with Cohere, Groq and a notice when it is not.

`POST /api/invoke` accepts:

```json
{
  "problem": "Explain database indexes to a junior developer",
  "modelA": "anthropic/claude-sonnet-5.5",
  "modelB": "google/gemini-3.8-flash"
}
```

The response contains `battleId`, `persisted`, `cached`, `result` and `metrics`. `result` has `model_1`, `model_2`, `solution_1`, `solution_2` and a `judge` object with both scores, both feedback strings and `winner` (`solution_1`, `solution_2` or `tie`). `cached: true` means the shared cache answered and no model call was made.

`POST /api/battle/stream` returns `text/event-stream`. Events are `start`, `token`, `corner`, `judge`, `done` and `error`; every data line is JSON. A cached bout emits `start` then `done`. The full contract is in [`docs/openapi.yaml`](docs/openapi.yaml).

| Status | Cause |
|---|---|
| `400` | Empty prompt, over 2,000 characters, invalid JSON or oversized body |
| `429` | More than 6 requests per minute or 40 per hour from one IP; sends `Retry-After` |
| `503` | A provider circuit is open |
| `504` | The bout exceeded 60 seconds |
| `500` | Upstream provider failure or missing provider configuration |

Unknown model IDs are not an error. They resolve to the default pair.

## Tests

```bash
cd backend
npm test                     # 51 tests: prompt, cache, rate limits, pricing, catalog, judge, retry, telemetry, store, routes, SSE
npm run typecheck            # tsc --noEmit
npm run load:test            # process-cache load test (2,000 requests)
npm run load:shared          # MongoDB shared-cache load test (300 requests; needs MONGODB_URI)

cd ../frontend
npm run build                # production build
npm run lint                 # ESLint
npm run test:e2e             # 2 Playwright tests against a mock API
```

The API tests do not call an external model provider. Playwright starts the API with `ARENA_MOCK=1` and Vite on port 5172, then checks streamed tokens, the scorecard, the global card, and that prompt text is absent from the public card.

Set `TEST_MONGODB_URI` to run the five shared cache and rate-limit integration tests against MongoDB. Without it those tests are skipped; CI provides a `mongo:7` service.

## Performance

The cached path has two profiles. The process fallback was measured at **p50 21.44 ms, p95 37.79 ms, p99 69.72 ms** over 2,000 requests at concurrency 25, or **1,031 req/s**. The shared MongoDB cache was measured at **p50 55.36 ms, p95 390.11 ms, p99 574.22 ms** over 300 requests at concurrency 10, or **95.8 req/s**, against Atlas from a local client. The shared figure includes the database round trip and is a rough operating point, not a promise for every region.

Both harnesses warm one battle, disable rate limiting locally, and assert that every measured response is `cached: true`. The shared harness writes to a disposable database and drops it afterwards. Full method and raw numbers: [`docs/performance.md`](docs/performance.md).

## Deployment

- The web app is on Vercel. `frontend/vercel.json` rewrites all client paths to `index.html`; there is no API proxy.
- The client calls `https://model-compare-api.onrender.com` by default. CORS is restricted to the production domain plus localhost.
- The API is on Render's free plan. The first request after idle can take around 50 seconds; the 60-second bout timeout starts after the request reaches the API.
- Add `OPENROUTER_API_KEY` in the Render dashboard to turn on the six-model catalog.
- Add `MONGODB_URI` in the Render dashboard for persistence. Without it the global card uses the memory store and resets on deploy.
- `trust proxy` is set to 1 so rate limits key on the client IP from the hosting proxy.
- GitHub Actions runs API tests and typecheck, web lint and build, Playwright, and a Docker smoke test. A separate scheduled workflow pings the production `/health` endpoint every 30 minutes.

## Limits and notes

- The local fight card, model pair and personal record are per browser; clearing storage removes them. The global card is server-side.
- Stored battles expire after 180 days. The public card never exposes prompt text or full answers.
- Shared reports live in the URL. Anyone with the link can read the prompt and both answers, and chat apps can truncate long URLs. Prefer Markdown export for long or sensitive reports.
- Share payloads are capped at 16,000 encoded characters. Older links without model names still open and display Cohere and Groq.
- The judge is fixed per mode. It is not selectable, and a bout can use that model as both Fighter A and the judge.
- Cost is only recorded when the provider returns it. The app does not guess prices; absence of cost is shown as no cost.
- Token counts are estimated and marked when the provider returns no usage metadata. The fallback judge is always estimated.
- The response cache and rate limits are shared through MongoDB when it is configured, so they survive a restart and hold across instances. Without MongoDB they fall back to process-local memory and reset on restart. The shared cache can still return a 30-minute-old result for the same prompt and pair. It is not a distributed lock: two instances that miss the same key at the same moment can both run the bout before either writes it.
- The 60-second timeout stops the client waiting but does not cancel model calls already in flight.
- Fallback mode ignores the requested pair and labels the result Cohere and Groq.
- The endpoint is public and unauthenticated; abuse protection is the per-IP limit.
- Only the six catalog IDs can reach a provider; unknown IDs fall back to the default pair. A missing key never unlocks an arbitrary provider ID.
- The API runs on a free Render instance, so cold starts can be slow.
- Mock providers are refused in production; `ARENA_MOCK` is a test hook, not a demo mode.

## License

MIT. See [LICENSE](LICENSE).
