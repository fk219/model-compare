# ModelCompare architecture

## What the system does

One prompt becomes a bout. Two models answer in parallel, a fixed judge scores both answers, and the winner is derived from the two scores. A finished bout is stored so the global card can rank models across visitors.

The public surface is three things: the arena, the global card, and a read-only share link. Share links still carry the full report in the URL hash; they do not depend on the database.

## Runtime shape

```
React client (Vercel)
  |  GET  /api/models
  |  GET  /api/leaderboard
  |  GET  /api/battles
  |  POST /api/invoke              JSON battle
  |  POST /api/battle/stream       POST + SSE
  v
Express API (Render)
  |-- helmet, CORS allowlist, 16 KB JSON cap
  |-- per-IP limits: 6/min and 40/hour, Mongo-backed when available
  |-- request id + one log line per response
  |-- shared TTL response cache (MongoDB, 30 min; process LRU fallback)
  |-- 60 s timeout guard on the JSON route
  v
Arena orchestrator
  |-- corner A --> provider call --|
  |-- corner B --> provider call --| parallel, each with retry + breaker
  |-- judge    --> fixed judge model
  v
Battle record
  |-- MongoDB Atlas (deployed)
  `-- in-memory store (tests, or Mongo outage)
```

## Modules

| Path | Responsibility |
|---|---|
| `backend/src/app.ts` | Express wiring, routes, SSE channel, persistence boundary |
| `backend/src/ai/arena.ts` | Explicit battle orchestration, streaming orchestration, mode selection |
| `backend/src/ai/corners.ts` | One fighter call with retry, breaker, latency and usage |
| `backend/src/ai/judge.runner.ts` | Judge call, structured-output fallback, usage |
| `backend/src/ai/judge.ts` | Judge schema, prompts, defensive JSON parser, winner logic |
| `backend/src/ai/models.ts` | Curated catalog and pair resolution |
| `backend/src/lib/resilience.ts` | Retry policy and per-provider circuit breaker |
| `backend/src/lib/telemetry.ts` | Provider usage extraction and marked token estimate |
| `backend/src/data/mongoStore.ts` | Durable store, indexes, TTL, aggregation |
| `backend/src/data/memoryStore.ts` | Same interface without durability |
| `backend/src/data/mongoCache.ts` | Shared MongoDB TTL response cache |
| `backend/src/data/mongoRateLimitStore.ts` | Atomic shared per-IP counters |
| `backend/src/data/shared.ts` | Selects shared or process-local cache and limits |
| `backend/src/arena/cache.ts` | Cached battle shape and cache contract |
| `backend/src/arena/types.ts` | Shared battle, metric, leaderboard types |
| `frontend/src/features/chat/services/chat.api.js` | JSON and SSE clients |
| `frontend/src/features/chat/components/LeaderboardPanel.jsx` | Global card and recent bouts |

## Battle record

Each stored document contains:

- `battleId`, `createdAt`, `prompt`, `mode`, `source`, `cacheHit`
- `fighterA` and `fighterB`: catalog id, label, provider
- `result`: both answers and the judge verdict
- `metrics`: per-call latency, attempts, input/output tokens, token-estimate flag, and cost when the provider reports it
- `contestants`: a denormalized two-row view used by the leaderboard aggregation

`battleId` is unique. Indexes cover `createdAt`, `contestants.modelId`, and a 180-day TTL on `createdAt`. The TTL index is the retention mechanism; Atlas removes expired documents on its own schedule.

Public history endpoints read a projection that excludes the prompt and full answers. There is no public endpoint that returns a stored prompt.

## Leaderboard

The Mongo store unwinds `contestants` and groups by model id. It counts wins, losses, and ties, averages score and latency, sums tokens, and sums cost only when the provider reported a number. The in-memory store uses the same rules in `src/data/aggregate.ts` so tests and local development match the deployed read model.

Sorting is wins, then win rate, then average score. With a small sample this is a record, not a ranking of model quality; the UI says so.

## Retry and circuit breaker

Retries apply to 408, 409, 425, 429, 5xx, and common network errors. The default budget is three attempts with exponential backoff and jitter. A 400 or a schema error is not retried.

Each provider/model pair has a breaker. Five consecutive failures open it for thirty seconds. While open, calls fail fast with `PROVIDER_CIRCUIT_OPEN`; after the cooldown one probe is allowed, and a success closes the breaker. The non-streaming route returns 503 with a retry hint. The streaming route sends an `error` event because the response headers are already sent.

The streaming path can only retry before the first token reaches the client. A mid-stream retry would duplicate text in the live view.

## Telemetry

- Latency is measured per call and for the whole bout.
- Tokens come from LangChain's `usage_metadata` or the provider's `response_metadata.usage` when present.
- When a provider returns no usage, the API estimates `ceil(characters / 4)` and marks `tokensEstimated: true`.
- Cost is recorded only when the provider returns a numeric cost. The app does not invent prices from a hard-coded table.
- The fallback judge uses the structured agent response, which does not expose usage, so its tokens are marked as estimated.

## Streaming protocol

`POST /api/battle/stream` returns `text/event-stream` with JSON payloads:

| Event | Payload |
|---|---|
| `start` | battle id, mode, cached flag, both model objects |
| `token` | `{ corner, text }` |
| `corner` | `{ corner, metrics }` |
| `judge` | judge model id |
| `done` | battle id, persisted flag, result, metrics |
| `error` | error message, code, optional retryAfter |

A heartbeat comment is written every 15 seconds. The client parses frames manually, resolves on `done`, and falls back to the JSON route if the stream breaks. The server persists only after both corners and the judge finish; a client disconnect before that point skips the write.

## Cache and rate limits

The response cache is keyed by prompt, model pair, and mode. With MongoDB configured it lives in the `battle_cache` collection; the cache key is SHA-256 hashed before it becomes a Mongo `_id`, so prompt text is not stored in the keyspace. Reads filter on `expiresAt`, and a TTL index removes expired documents. A second instance sees the same cache immediately, and a restart does not cold-start it. A cache hit returns the original `battleId` and does not create a second record, which keeps repeated bouts out of the leaderboard. There is no LRU cap on the shared cache; the 30-minute TTL is the bound.

Without MongoDB, the API uses `MemoryBattleCache`, a 100-entry LRU with the same 30-minute TTL. Tests and local development run this path.

The per-IP minute and hour counters use `MongoRateLimitStore` when MongoDB is available. Each increment is one atomic pipeline update, so concurrent instances cannot overwrite each other's counts. A TTL index removes counters when their window closes. If the store throws, the limiter fails open and logs; a database outage should not stop the arena from answering.

Both paths share the same async cache contract in `src/arena/cache.ts`, so the routes do not branch on the active implementation.

## Failure behaviour

| Failure | Behaviour |
|---|---|
| MongoDB unreachable at boot | API starts with the memory store and reports `degraded: true` |
| MongoDB write fails | The bout still returns to the client with `persisted: false` |
| Shared cache read/write fails | The bout runs without the cache; the error is logged |
| Shared rate-limit store fails | The limiter fails open and logs; the request continues |
| Provider 429 / 5xx | Retried, then the breaker records the failure |
| Breaker open | 503 on JSON, `error` event on SSE |
| Bout over 60 s | 504 on JSON; streaming stays bounded by the provider stream |
| Client disconnects mid-stream | The SSE channel closes; no record is written |

## Limits

- Mock providers exist only when `ARENA_MOCK=1` and `NODE_ENV` is not `production`.
- With MongoDB, the cache and limits are shared across instances; without it they are per process and reset on deploy.
- The shared cache is not a distributed lock. Concurrent misses on different instances can run the same bout twice before one of them writes the cache.
- The free Render instance can cold start; the 60-second budget starts at the API, not the browser.
- Public share links are URL-carried and unrelated to the database.
- The judge is fixed per mode. It is not a benchmark, and a bout can use the judge model as a fighter.
