# Data layer

Battle persistence, leaderboard aggregation, the response cache, and shared rate-limit counters.

## Files

- `store.ts` — the `BattleStore` interface used by the routes.
- `mongoStore.ts` — MongoDB battle records, indexes, TTL retention, and leaderboard aggregation.
- `memoryStore.ts` — in-process implementation for tests and boot fallback.
- `aggregate.ts` — pure leaderboard and summary builders shared by both stores.
- `mongoCache.ts` — cross-instance MongoDB TTL response cache; keys are SHA-256 hashes.
- `memoryCache.ts` — 100-entry process LRU cache used when MongoDB is absent.
- `mongoRateLimitStore.ts` — atomic per-IP minute/hour counters for `express-rate-limit`.
- `shared.ts` — chooses shared MongoDB resources or process-local fallbacks.
- `index.ts` — builds the store and its cache/rate-limit dependencies at boot.
- `mongoShared.test.ts` — integration tests for the shared cache and counters; needs `TEST_MONGODB_URI`.
- `aggregate.test.ts` — tests for the pure leaderboard builders.

The Mongo cache and counters share the battle store's `MongoClient`; closing the store closes the database connection for all three.
