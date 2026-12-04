# ModelCompare performance

Measured on 2026-12-05 with `npm run load:test` in `backend/`.

## Cached battle path

The load test warms one `/api/invoke` battle, then measures the cached HTTP response with no provider calls and no database write. Rate limiting is disabled only inside this local harness.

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

## Cost estimation

Fighter and judge metrics use provider-reported cost first. When a provider omits cost, the API reads OpenRouter's public model list (per-token prices, no API key required), caches it for one hour, and estimates the call cost from input/output tokens. Fallback fighters map to their OpenRouter slugs:

- Cohere → `cohere/command-r7b-12-2024`
- Groq → `openai/gpt-oss-120b`

The estimate is only stored when the model appears in the price list; unknown models keep `costUsd: null` rather than inventing a number.
