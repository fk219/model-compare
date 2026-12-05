import { CACHE_MAX_ENTRIES, CACHE_TTL_MS, type BattleCache, type CachedBattle } from "../arena/cache.js"
import { LruTtlCache } from "../lib/lruCache.js"

/**
 * Process-local cache used by tests, local development without MongoDB, and
 * the boot fallback. It is deliberately not shared between instances.
 */
export class MemoryBattleCache implements BattleCache {
    readonly kind = "memory" as const
    readonly maxEntries: number
    readonly ttlMs: number
    private readonly cache: LruTtlCache<CachedBattle>

    constructor(maxEntries = CACHE_MAX_ENTRIES, ttlMs = CACHE_TTL_MS) {
        this.maxEntries = maxEntries
        this.ttlMs = ttlMs
        this.cache = new LruTtlCache<CachedBattle>(maxEntries, ttlMs)
    }

    async get(key: string): Promise<CachedBattle | undefined> {
        return this.cache.get(key)
    }

    async set(key: string, value: CachedBattle): Promise<void> {
        this.cache.set(key, value)
    }

    async size(): Promise<number> {
        return this.cache.size
    }

    async close(): Promise<void> {
        // No resources to release.
    }
}
