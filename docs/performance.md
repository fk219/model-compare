# ModelCompare performance

Measured on 2026-12-05 and 2026-12-06 from a local Windows client.

## Cached battle path, process fallback

The load test warms one `/api/invoke` battle, then measures the cached HTTP response with no provider calls and no database write. Rate limiting is disabled only inside this local harness. This is the path used when `MONGODB_URI` is absent.

| Metric | Result |
|---|---|
| Requests | 2,000 |
| Concurrency | 25 |
| Throughput | 1,031 req/s |
| p50 | 21.44 ms |
| p95 | 37.79 ms |
| p99 | 69.72 ms |
| Max | 72.43 ms |

Command:

```bash
cd backend
npm run load:test
```

`LOAD_REQUESTS` and `LOAD_CONCURRENCY` can override the defaults.

## Cached battle path, shared MongoDB cache

The shared harness uses `MongoBattleStore` and `MongoBattleCache` against Atlas, writes one warm-up battle to a disposable database, then measures cached reads. Each measured request makes one Mongo lookup and no provider call. The database is dropped at the end.

| Metric | Result |
|---|---|
| Requests | 300 |
| Concurrency | 10 |
| Throughput | 95.8 req/s |
| p50 | 55.36 ms |
| p95 | 390.11 ms |
| p99 | 574.22 ms |
| Max | 635.98 ms |

Command:

```bash
cd backend
npm run load:shared
```

This is a local-client-to-Atlas measurement, so it includes the public network path. A Render instance in the same region as the database should see lower round-trip time. The result is useful as an operating point, not a capacity guarantee. The shared cache trades some latency for a cache that survives restarts and is visible to every API instance.

## Cost estimation

Fighter and judge metrics use provider-reported cost first. When a provider omits cost, the API reads OpenRouter's public model list (per-token prices, no API key required), caches it for one hour, and estimates the call cost from input/output tokens. Fallback fighters map to their OpenRouter slugs:

- Cohere → `cohere/command-r7b-12-2024`
- Groq → `openai/gpt-oss-120b`

The estimate is only stored when the model appears in the price list; unknown models keep `costUsd: null` rather than inventing a number.
