# ADR 002: MongoDB for battles, with an in-memory fallback

## Context

The app was browser-only: the fight card and leaderboard lived in `localStorage`. That made "the global card" impossible and left no evidence that a bout happened outside one browser. The portfolio needed a durable, cross-visitor read model without adding accounts.

## Decision

Store finished battles in MongoDB Atlas under a `battles` collection. Each record keeps the prompt, both answers, the verdict, per-call metrics, and a denormalized two-row `contestants` array for leaderboard aggregation. A unique index covers `battleId`; a TTL index expires records after 180 days.

The store is behind a `BattleStore` interface. Tests and local runs use `MemoryBattleStore`; the deployed API uses `MongoBattleStore`. If Atlas is unreachable at boot, the API falls back to memory and reports `degraded: true` rather than failing to start. If a write fails after a bout, the result still returns with `persisted: false`.

## Consequences

- The global card works across visitors and survives deploys.
- The judge evaluation script can re-read real prompts and answers.
- Prompts are now server-side data. The privacy page, retention window, and public projection were updated to say so; `/api/battles` never returns prompt text.
- Leaderboard history is bounded by the retention window.
- The Mongo aggregation and the memory aggregator must stay in sync; both are covered by tests.
