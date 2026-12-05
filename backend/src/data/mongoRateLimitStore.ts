import type { Collection, Db } from "mongodb"
import type { Options, Store } from "express-rate-limit"

type RateLimitDocument = {
    _id: string
    totalHits: number
    resetAt: Date
    updatedAt: Date
}

/**
 * Shared per-IP hit counter. The increment is a single atomic pipeline update,
 * so two instances cannot both read the same count and overwrite each other.
 * A TTL index removes counters once their window closes.
 *
 * If MongoDB is unavailable the store fails open: the arena keeps serving and
 * the DB outage surfaces through the battle store and readiness endpoint.
 */
export class MongoRateLimitStore implements Store {
    readonly localKeys = false
    private readonly collection: Collection<RateLimitDocument>
    private readonly namespace: string
    private windowMs: number

    private constructor(
        collection: Collection<RateLimitDocument>,
        namespace: string,
        windowMs: number,
    ) {
        this.collection = collection
        this.namespace = namespace
        this.windowMs = windowMs
    }

    static async create(db: Db, namespace: string, windowMs: number): Promise<MongoRateLimitStore> {
        const collection = db.collection<RateLimitDocument>(`rate_limits_${namespace}`)
        await collection.createIndex(
            { resetAt: 1 },
            { expireAfterSeconds: 0, name: `${namespace}_reset` },
        )
        return new MongoRateLimitStore(collection, namespace, windowMs)
    }

    init(options: Options): void {
        this.windowMs = options.windowMs
    }

    private update(key: string, now: Date, resetAt: Date, upsert: boolean) {
        return this.collection.findOneAndUpdate(
            { _id: key },
            [
                {
                    $set: {
                        totalHits: {
                            $cond: [
                                { $gt: ["$resetAt", now] },
                                { $add: [{ $ifNull: ["$totalHits", 0] }, 1] },
                                1,
                            ],
                        },
                        resetAt: {
                            $cond: [{ $gt: ["$resetAt", now] }, "$resetAt", resetAt],
                        },
                        updatedAt: now,
                    },
                },
            ],
            { upsert, returnDocument: "after" },
        )
    }

    async increment(key: string): Promise<{ totalHits: number; resetTime: Date }> {
        const now = new Date()
        const fallbackReset = new Date(now.getTime() + this.windowMs)

        try {
            let document: { totalHits: number; resetAt: Date } | null | undefined
            try {
                document = await this.update(key, now, fallbackReset, true)
            } catch (error) {
                // Two first requests for a new client can race the upsert. The
                // loser updates the document the winner inserted.
                if ((error as { code?: number }).code !== 11000) throw error
                document = await this.update(key, now, fallbackReset, false)
            }

            return {
                totalHits: document?.totalHits ?? 1,
                resetTime: document?.resetAt ?? fallbackReset,
            }
        } catch (error) {
            console.error(
                `Shared rate limit "${this.namespace}" unavailable; allowing request`,
                error,
            )
            return { totalHits: 1, resetTime: fallbackReset }
        }
    }

    async decrement(key: string): Promise<void> {
        try {
            await this.collection.updateOne(
                { _id: key, totalHits: { $gt: 0 } },
                { $inc: { totalHits: -1 } },
            )
        } catch (error) {
            console.error(`Shared rate limit "${this.namespace}" decrement failed`, error)
        }
    }

    async resetKey(key: string): Promise<void> {
        try {
            await this.collection.deleteOne({ _id: key })
        } catch (error) {
            console.error(`Shared rate limit "${this.namespace}" reset failed`, error)
        }
    }

    async resetAll(): Promise<void> {
        try {
            await this.collection.deleteMany({})
        } catch (error) {
            console.error(`Shared rate limit "${this.namespace}" resetAll failed`, error)
        }
    }

    async shutdown(): Promise<void> {
        // The collection shares the battle store's MongoClient.
    }
}
