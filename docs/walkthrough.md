# ModelCompare — 90-second walkthrough

**Demo access:** no login. Open [modelcompare.furqankhan.dev](https://modelcompare.furqankhan.dev); on a sleeping free-tier API the client pings `/health` with a 90-second wake budget and shows "waking the arena".

| Time | What to show | What to say |
|---|---|---|
| 0:00–0:10 | Arena | “One prompt, two models, one judge. The judge is a separate, fixed model so changing fighters never changes how scoring works.” |
| 0:10–0:25 | Pick pair → send | “Both answers stream in over SSE, token by token. If the stream fails, the client falls back to the JSON route.” |
| 0:25–0:40 | Split duel → judges' scorecard | “The judge returns a 0–10 score and written reasoning per corner. The winner is derived from the scores — the judge never picks a winner directly.” |
| 0:40–0:55 | Global card | “Every finished bout is stored with latency and token counts. The leaderboard aggregates wins, losses, ties, and averages — a server-side read model, not client state.” |
| 0:55–1:10 | Repeat the same bout | “A repeated prompt and pair is served from a shared MongoDB cache. A cache hit never creates a second record or double-counts the leaderboard.” |
| 1:10–1:25 | Metrics endpoint | “/api/metrics shows uptime, the active store, cache size, circuit-breaker states, and bout p50/p95. Rate limits are enforced through MongoDB so the windows hold across instances.” |
| 1:25–1:30 | Close | “The interesting engineering is the resilience layer: retries, circuit breakers, and honest degradation — not the chat UI.” |

## If asked for the hardest part

Provider failure. On a free-tier key, 429s and 5xx are normal. Every provider call goes through retry with exponential backoff and jitter, and a per-provider circuit breaker opens after five consecutive failures for thirty seconds — the API answers 503 instead of hammering the provider, and `/health/ready` reports degraded mode when the shared store is down.
