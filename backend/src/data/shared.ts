import type { Db } from "mongodb"
import type { Store } from "express-rate-limit"
import type { BattleCache } from "../arena/cache.js"
import { INVOKE_LIMITS } from "../lib/rateLimit.js"
import { MemoryBattleCache } from "./memoryCache.js"
import { MongoBattleCache } from "./mongoCache.js"
import { MongoRateLimitStore } from "./mongoRateLimitStore.js"

export type SharedResources = {
    cache: BattleCache
    rateLimitStores?: {
        minute: Store
        hour: Store
    }
}

/**
 * Local and test mode has no shared database, so the cache and limits stay in
 * process. The same interface is used so routes do not need to know.
 */
export const createMemoryShared = (): SharedResources => ({
    cache: new MemoryBattleCache(),
})

/**
 * Deployed mode puts the response cache and both per-IP counters in the same
 * MongoDB database as the battle store. All instances see the same cache and
 * the same limit counters.
 */
export const createMongoShared = async (db: Db): Promise<SharedResources> => {
    const cache = await MongoBattleCache.create(db)
    const minute = await MongoRateLimitStore.create(
        db,
        "invoke_minute",
        INVOKE_LIMITS.minute.windowMs,
    )
    const hour = await MongoRateLimitStore.create(db, "invoke_hour", INVOKE_LIMITS.hour.windowMs)

    return {
        cache,
        rateLimitStores: { minute, hour },
    }
}
