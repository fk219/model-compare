# ModelCompare — security and performance pass

Scope: the bout path from prompt validation through provider calls, judge scoring, caching, persistence, and the public read models.

## Input validation and abuse limits

- Prompt cap of 2,000 characters, enforced on client and server; empty and non-string prompts are rejected with 400.
- Duplicate pair resolution happens on the server.
- JSON bodies capped at 16 kB.
- Per-IP limits: 6 requests/minute and 40 requests/hour, enforced through MongoDB when the shared store is active so the windows hold across API instances.

## Provider resilience and authorization

- No user accounts; nothing is user-scoped to protect.
- Provider calls retry on 429, 5xx, and network errors with exponential backoff and jitter; a 400 is never retried.
- A per-provider circuit breaker opens after five consecutive failures for thirty seconds; while open, the API returns 503 or an SSE `error` event with a `retryAfter` hint.
- A 60-second upstream timeout answers 504 with a specific message.
- The judge runs on a fixed model with structured output; scores are clamped to 0–10 and the winner is derived, not asserted.

## Data and indexes

- Battle records expire after 180 days (TTL).
- The response cache is keyed by trimmed prompt + fighter pair with a 30-minute TTL; a cache hit never creates a second record.
- The leaderboard aggregates stored bouts and returns recent metadata without prompt text.
- `GET /api/leaderboard` and `GET /api/battles` are public read models; no secrets, no user identifiers.

## Availability and operations

- `/health` reports uptime; `/health/ready` reports the active store and `degraded: true` on the memory fallback.
- `/api/metrics` exposes uptime, mode, store, cache size, breaker states, and bout p50/p95.
- Every response carries a request id and one structured log line.
- Helmet headers and a CORS allowlist (production origin plus localhost).

## Performance

Frontend build output:

| Bundle | Size | Gzip |
|---|---|---|
| Main app entry | 345.42 kB | 108.73 kB |
| CSS | 55.63 kB | 11.23 kB |

Operational evidence is in the README and `docs/performance.md`: cached bouts avoid provider latency entirely, and the metrics endpoint reports measured bout latency percentiles rather than claimed numbers.

## Cold start

The API sleeps on the free tier. The client pings `/health` with a 90-second wake budget, shows a "waking the arena" state with the prompt queued, and offers Retry if the catalog still fails.

## Findings

- **No critical gap found.** Rate limits, prompt caps, timeouts, and circuit breakers are all present on the reviewed path.
- The shared rate-limit tests skip without `TEST_MONGODB_URI`; in CI they run against a real Mongo instance.
- The global card is influenceable by any visitor since there are no accounts. Acceptable for a demo; a competitive product would gate bouts behind sessions.
- Next step: version the judge prompt and track score drift over time via the stored records.

## Verification commands

```bash
cd backend && npm test
cd frontend && npm run build && npm run lint
```

## Live LCP check

Measured on the live site at 1440x900, warm: LCP 1.88 s - inside the 2.5 s threshold.
