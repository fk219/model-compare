# ModelCompare runbook

## Local start

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run dev
```

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

The default API is `http://localhost:3000`; the web app is `http://localhost:5173` or `5172`. Without `MONGODB_URI`, the API uses the in-memory store and the global card resets on restart.

## Environment

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No | API port, default 3000 |
| `NODE_ENV` | No | `production` refuses mock providers |
| `OPENROUTER_API_KEY` | No | Turns on the six-model catalog and the OpenRouter judge |
| `OPENROUTER_BASE_URL` | No | Defaults to `https://openrouter.ai/api/v1` |
| `OPENROUTER_HTTP_REFERER` | No | Attribution header |
| `OPENROUTER_APP_TITLE` | No | Attribution title |
| `COHERE_API_KEY` | Fallback | Red corner when OpenRouter is off |
| `GROQ_API_KEY` | Fallback | Blue corner and fallback judge |
| `MONGODB_URI` | Deployed | Battle persistence, shared cache and rate limits; memory fallback when absent |
| `MONGODB_DB` | No | Database name, default `modelcompare` |
| `TEST_MONGODB_URI` | Tests | Enables the shared cache and rate-limit integration tests |
| `CORS_ORIGINS` | No | Comma-separated allowlist |
| `VITE_API_URL` | No | Frontend API origin |
| `ARENA_MOCK` | Tests only | `1` enables deterministic mock providers outside production |

The deployed API needs `MONGODB_URI`. Add it in the Render dashboard; the value is not committed. The database name is `modelcompare`, and the app creates its indexes on boot.

## Health checks

```bash
curl http://localhost:3000/health
curl http://localhost:3000/health/ready
curl http://localhost:3000/api/metrics
```

`/health` is liveness. `/health/ready` pings the store and returns 200 with `database: "up"`, or 200 with `database: "memory"` and `degraded: true` when no URI is configured. A configured MongoDB that cannot be reached at boot falls back to memory; the API stays up.

`/api/metrics` reports uptime, mode, store, judge model, cache kind and size, breaker states, and battle summary percentiles. The cache is MongoDB-backed when the store is MongoDB; `maxEntries` is `null` for the shared TTL cache and a number for the process LRU fallback.

## Run the tests

```bash
cd backend
npm test
npm run typecheck
```

The suite covers prompt validation, cache, shared rate limits, catalog, judge parsing, retry/breaker behaviour, usage extraction, leaderboard aggregation, invocation persistence, cache hits, readiness, and the SSE event sequence. It does not call a provider. The five shared-cache/rate-limit tests need `TEST_MONGODB_URI`; without it they are reported as skipped. CI runs a MongoDB service and sets that variable.

```bash
cd frontend
npm run lint
npm run build
npm run test:e2e
```

The Playwright suite starts the API in mock mode on port 3100 and Vite on 5172. It checks streaming text, the scorecard, the global card, and that prompt text is absent from the public card. Install Chromium once with `npx playwright install chromium`.

## Seed real battles

```bash
cd backend
npm run seed
```

This runs six curated prompts against the active provider mode and writes real records to MongoDB. It refuses to run in mock mode and refuses the memory store. Groq's free tier caps tokens per minute, so the script spaces calls out and retries after a circuit cooldown. Use `--force` to insert duplicates.

## Judge evaluation

```bash
cd backend
npm run eval:judge -- --limit=8
```

The script re-judges stored battles with the two answers swapped. It writes `docs/judge-evaluation.md` and `docs/judge-evaluation.json` with winner agreement, mean absolute score change, first-position rate, and latency. It requires MongoDB and a working judge provider. It is a position-bias check, not a quality benchmark.

## Docker

```bash
cd backend
docker build -t modelcompare-api .
docker run --rm -p 3000:3000 -e NODE_ENV=test -e ARENA_MOCK=1 modelcompare-api
curl http://localhost:3000/health
```

The image runs `tsx server.ts`; it does not need a build step. CI builds the image, boots it in mock mode, and checks `/health` and `/api/models`.

## Deploy

1. Push `main`. Render auto-deploys the API and Vercel deploys the web app.
2. Confirm the Render service has `MONGODB_URI` and the provider keys.
3. Check `/health/ready` for `database: "up"`.
4. Open the arena, run one bout, and open the global card.

If the deploy is green but the card is empty, check the Render logs for `Battle store: memory`. That means the URI is missing or Atlas refused the connection.

## Common failures

| Symptom | Likely cause | Action |
|---|---|---|
| `PROVIDER_CIRCUIT_OPEN` | Provider repeated 429/5xx | Wait 30 s; check provider status and quotas |
| 504 on `/api/invoke` | Bout exceeded 60 s | Retry, shorten prompt, or check provider latency |
| Global card empty after bouts | Memory store or failed writes | Check `/health/ready`, Render logs, `persisted` in the response |
| SSE closes early | Proxy or client disconnect | The client falls back to `/api/invoke`; check Render logs |
| Judge feedback has replacement characters | Provider encoding quirk | Cosmetic; the verdict is still parsed |
| Seeding fails with 429 | Groq tokens-per-minute cap | Wait for the cooldown; the script already spaces calls |

## Retention and privacy

Stored battles expire after 180 days through a MongoDB TTL index. The public card shows aggregate standings and bout metadata only; prompt text is not returned by `/api/battles`. The share link remains a client-side URL payload and is independent of storage.
