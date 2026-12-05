import config from "../config/config.js"
import { MemoryBattleStore } from "./memoryStore.js"
import { MongoBattleStore } from "./mongoStore.js"
import { createMemoryShared, createMongoShared, type SharedResources } from "./shared.js"
import type { BattleStore } from "./store.js"

export type StoreInit = {
    store: BattleStore
    shared: SharedResources
    fallbackReason?: string
}

const memoryFallback = (fallbackReason: string): StoreInit => ({
    store: new MemoryBattleStore(),
    shared: createMemoryShared(),
    fallbackReason,
})

/**
 * MongoDB is the deployed store. If the configured database is unreachable, the
 * API still boots with the in-memory store and process-local limits so
 * comparisons keep working; health reports the degradation instead of hiding it.
 */
export const createBattleStore = async (): Promise<StoreInit> => {
    if (!config.MONGODB_URI) {
        return memoryFallback("MONGODB_URI is not set")
    }

    let mongoStore: MongoBattleStore | undefined

    try {
        mongoStore = await MongoBattleStore.connect(config.MONGODB_URI, config.MONGODB_DB)
        const shared = await createMongoShared(mongoStore.database)
        return { store: mongoStore, shared }
    } catch (error) {
        await mongoStore?.close().catch(() => undefined)
        const reason = error instanceof Error ? error.message : "unknown MongoDB error"
        console.error(`MongoDB unavailable, using the in-memory store: ${reason}`)
        return memoryFallback(reason)
    }
}

export type { BattleStore }
