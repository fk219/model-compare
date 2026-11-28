import config from "../config/config.js"
import { MemoryBattleStore } from "./memoryStore.js"
import { MongoBattleStore } from "./mongoStore.js"
import type { BattleStore } from "./store.js"

export type StoreInit = {
    store: BattleStore
    fallbackReason?: string
}

/**
 * MongoDB is the deployed store. If the configured database is unreachable, the
 * API still boots with the in-memory store so comparisons keep working; health
 * reports the degradation instead of hiding it.
 */
export const createBattleStore = async (): Promise<StoreInit> => {
    if (!config.MONGODB_URI) {
        return {
            store: new MemoryBattleStore(),
            fallbackReason: "MONGODB_URI is not set",
        }
    }

    try {
        const store = await MongoBattleStore.connect(config.MONGODB_URI, config.MONGODB_DB)
        return { store }
    } catch (error) {
        const reason = error instanceof Error ? error.message : "unknown MongoDB error"
        console.error(`MongoDB unavailable, using the in-memory store: ${reason}`)
        return {
            store: new MemoryBattleStore(),
            fallbackReason: reason,
        }
    }
}

export type { BattleStore }
