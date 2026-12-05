import { createHash } from "node:crypto"
import type { Collection, Db } from "mongodb"
import { CACHE_TTL_MS, type BattleCache, type CachedBattle } from "../arena/cache.js"

type CacheDocument = {
    _id: string
    value: CachedBattle
    createdAt: Date
    expiresAt: Date
}

/**
 * Cross-instance response cache. The key is hashed before it becomes a Mongo
 * _id: prompts can be 2,000 characters and bson index keys are bounded. Hashing
 * also keeps prompt text out of the cache keyspace.
 *
 * The TTL is enforced twice: reads filter on expiresAt, and a Mongo TTL index
 * removes expired documents. There is no LRU cap because the cache is shared;
 * the TTL is the bound.
 */
export class MongoBattleCache implements BattleCache {
    readonly kind = "mongodb" as const
    readonly maxEntries = null
    readonly ttlMs: number
    private readonly collection: Collection<CacheDocument>

    private constructor(collection: Collection<CacheDocument>, ttlMs: number) {
        this.collection = collection
        this.ttlMs = ttlMs
    }

    static async create(
        db: Db,
        ttlMs = CACHE_TTL_MS,
        collectionName = "battle_cache",
    ): Promise<MongoBattleCache> {
        const collection = db.collection<CacheDocument>(collectionName)
        await collection.createIndex(
            { expiresAt: 1 },
            { expireAfterSeconds: 0, name: "battle_cache_expiry" },
        )
        return new MongoBattleCache(collection, ttlMs)
    }

    private id(key: string): string {
        return createHash("sha256").update(key).digest("hex")
    }

    async get(key: string): Promise<CachedBattle | undefined> {
        const document = await this.collection.findOne({
            _id: this.id(key),
            expiresAt: { $gt: new Date() },
        })
        return document?.value
    }

    async set(key: string, value: CachedBattle): Promise<void> {
        const now = new Date()
        const id = this.id(key)
        const update = {
            $set: {
                value,
                createdAt: now,
                expiresAt: new Date(now.getTime() + this.ttlMs),
            },
        }

        try {
            await this.collection.updateOne({ _id: id }, update, { upsert: true })
        } catch (error) {
            // Two instances can insert the same cache key at once. The second
            // insert loses the unique _id race; turn that into an update.
            if ((error as { code?: number }).code !== 11000) throw error
            await this.collection.updateOne({ _id: id }, update)
        }
    }

    async size(): Promise<number> {
        return this.collection.estimatedDocumentCount()
    }

    async close(): Promise<void> {
        // The cache shares the battle store's MongoClient.
    }
}
