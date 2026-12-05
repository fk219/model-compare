import type { BattleRun } from "./types.js"

export const CACHE_MAX_ENTRIES = 100
export const CACHE_TTL_MS = 30 * 60 * 1000

export type CachedBattle = BattleRun & {
    battleId: string
    persisted: boolean
}

/**
 * The response cache has two implementations: a bounded in-process LRU for
 * tests and local development, and a MongoDB-backed TTL cache when the arena
 * has a shared database. Both expose the same async contract so the routes do
 * not branch on which one is active.
 */
export interface BattleCache {
    readonly kind: "memory" | "mongodb"
    readonly maxEntries: number | null
    readonly ttlMs: number
    get(key: string): Promise<CachedBattle | undefined>
    set(key: string, value: CachedBattle): Promise<void>
    size(): Promise<number>
    close(): Promise<void>
}
