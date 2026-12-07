# ModelCompare — case study

**Live:** [modelcompare.furqankhan.dev](https://modelcompare.furqankhan.dev) · **Source:** [github.com/fk219/model-compare](https://github.com/fk219/model-compare) · **CI:** [ci.yml](https://github.com/fk219/model-compare/actions/workflows/ci.yml)

![Architecture](architecture.svg)

| Proof | Where |
|---|---|
| Live arena | https://modelcompare.furqankhan.dev |
| Demo access | No accounts; local fight card in `localStorage`, shared report in the URL |
| Tests | 51 API tests (46 pass, 5 Mongo-shared tests skip without `TEST_MONGODB_URI`) + web Playwright flows |
| CI | https://github.com/fk219/model-compare/actions/workflows/ci.yml |
| Metrics | `/api/metrics` — uptime, store, cache, breaker states, bout p50/p95 |

## Problem

Comparing language models usually means two browser tabs and a vibes-based verdict. ModelCompare turns one prompt into a structured bout: two models answer the same question in parallel, a separate fixed judge scores both answers out of ten with written reasoning, and the winner is derived from those scores. Finished bouts persist so a global card can show standings across visitors.

## Constraints

- No accounts. The local fight card and pair selection live in `localStorage`; a shared report is a compressed URL; the global card is a server-side read model.
- The judge must be independent of the fighters: fixed to `openai/gpt-4o-mini` when OpenRouter is configured, so changing fighters never changes how scoring works.
- Free-tier OpenRouter keys: rate limits, 5xx, and timeouts are expected, not exceptional.
- Answers stream token by token over SSE; a failed stream must fall back to the JSON route.
- Shared MongoDB is optional; the app must degrade to an in-memory store and say so.

## Architecture

- **Corners:** both fighter calls run through a shared resilience layer — retry with exponential backoff and jitter on 429/5xx/network, and a per-provider circuit breaker that opens after five consecutive failures for thirty seconds.
- **Judge:** one structured-output call with a zod schema. If the judge rejects structured output, it retries once with a JSON-only prompt and parses defensively. The winner is computed from the two scores, never invented by the judge.
- **Streaming:** `POST /api/battle/stream` emits token, judge-phase, and done events over SSE; a failed stream falls back to `POST /api/invoke`.
- **Caching:** a repeated prompt and pair is served from a shared MongoDB response cache (30-minute TTL), falling back to a process LRU. A cache hit never creates a second record.
- **Persistence:** every finished bout stores prompt, answers, verdict, latency, and token counts; records expire after 180 days. `GET /api/leaderboard` aggregates wins, losses, ties, win rate, average score, latency, and tokens.
- **Limits:** 2,000-character prompt cap on client and server; per-IP limits of 6/minute and 40/hour enforced through MongoDB when the shared store is active, so the windows hold across instances.
- **Operations:** `/health`, `/health/ready` (reports the active store and `degraded` on memory fallback), `/api/metrics`, request ids, one structured log line per request, helmet, 16 kB JSON cap.

## Failure handling

1. **Provider rate limit or 5xx:** retried with backoff and jitter; attempts are recorded per call.
2. **Provider down:** the circuit breaker opens and the API answers 503 or an SSE error event instead of hammering the provider.
3. **Upstream timeout:** 60-second budget answered with 504 and a specific message.
4. **Judge rejects structured output:** one JSON-only retry, then defensive parsing; scores are clamped to 0–10.
5. **Cache outage:** reads fall through to a fresh bout; writes are logged and swallowed.
6. **Database outage:** `/health/ready` reports `degraded: true`; the arena keeps running on memory.
7. **Sleeping free-tier API:** the client pings `/health` with a 90-second wake budget and queues the prompt.

## Tests and evidence

- **51 API tests** across 10 files: prompts and JSON extraction, LRU cache, retry/circuit resilience, telemetry, catalog, pricing, judge, leaderboard aggregation, shared-cache visibility across instances, and the full app surface (invoke, cache hits, SSE stream, readiness).
- Web Playwright flows cover the arena, scorecard, global card, and streaming.
- `npm test` in `backend/`; `npm run build` and `npm run lint` in `frontend/`; `npm run eval:judge` scores the judge against a fixture.

## Trade-offs

- **A separate judge call per bout.** Two extra provider calls, but scoring is consistent regardless of which models fight.
- **Deterministic hash-free caching keyed by prompt + pair.** A changed provider response for the same prompt is invisible for 30 minutes; that is the point of the cache.
- **The judge is a fixed model.** Cheap and consistent, but it has its own bias; `npm run eval:judge` measures it against a fixture instead of pretending otherwise.
- **No accounts.** Global standings can be influenced by any visitor; the read model stores no prompt text from the leaderboard route.

## What I would change next

- Add an ELO-style rating curve instead of raw win counts.
- Version the judge prompt so score history is comparable across prompt changes.
- Add a nightly job that re-scores stored bouts to detect judge drift.
- Expose per-provider token/cost totals on the global card.

## Review path

Use the [90-second walkthrough](walkthrough.md) and the [security and performance pass](security-performance.md).
