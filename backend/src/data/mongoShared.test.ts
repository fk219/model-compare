import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { MongoClient, type Db } from "mongodb"
import request from "supertest"
import { createApp } from "../app.js"
import type { BattleRun } from "../arena/types.js"
import type { CachedBattle } from "../arena/cache.js"
import { MemoryBattleStore } from "./memoryStore.js"
import { MongoBattleCache } from "./mongoCache.js"
import { MongoRateLimitStore } from "./mongoRateLimitStore.js"
import { createMongoShared } from "./shared.js"

const uri = process.env.TEST_MONGODB_URI
const skip = uri ? false : "TEST_MONGODB_URI is not set"

const withDb = async (run: (db: Db) => Promise<void>) => {
    const client = new MongoClient(uri!, {
        serverSelectionTimeoutMS: 8_000,
        connectTimeoutMS: 8_000,
    })

    let db: Db | undefined

    try {
        await client.connect()
        db = client.db(`mc_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`)
        await run(db)
    } finally {
        await db?.dropDatabase().catch(() => undefined)
        await client.close().catch(() => undefined)
    }
}

const cachedBattle = (battleId: string): CachedBattle => ({
    battleId,
    persisted: true,
    result: {
        model_1: "Alpha",
        model_2: "Beta",
        solution_1: "First answer",
        solution_2: "Second answer",
        judge: {
            solution_1_score: 8,
            solution_2_score: 7,
            solution_1_feedback: "Clearer.",
            solution_2_feedback: "Less specific.",
            winner: "solution_1",
        },
    },
    metrics: {
        totalMs: 120,
        solutionA: {
            modelId: "alpha/model",
            label: "Alpha",
            provider: "Alpha",
            latencyMs: 50,
            attempts: 1,
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: null,
        },
        solutionB: {
            modelId: "beta/model",
            label: "Beta",
            provider: "Beta",
            latencyMs: 60,
            attempts: 1,
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: null,
        },
        judge: {
            modelId: "judge",
            label: "Judge",
            provider: "Test",
            latencyMs: 10,
            attempts: 1,
            inputTokens: 30,
            outputTokens: 10,
            totalTokens: 40,
            tokensEstimated: false,
            costUsd: null,
        },
    },
})

const runBattle = (): BattleRun => {
    const { battleId: _battleId, persisted: _persisted, ...run } = cachedBattle("run")
    return run
}

test("shared cache is visible to a second instance and expires", { skip }, async () => {
    await withDb(async (db) => {
        const first = await MongoBattleCache.create(db, 60_000)
        const second = await MongoBattleCache.create(db, 60_000)
        const value = cachedBattle("battle-1")

        await first.set("prompt::a::b", value)

        assert.deepEqual(await second.get("prompt::a::b"), value)
        assert.equal(await second.size(), 1)

        // A prompt at the 2,000-character cap exceeds Mongo's index-key limit
        // if used raw; the cache hashes the key before it becomes _id.
        const longKey = `${"x".repeat(2_000)}::alpha/model::beta/model`
        await first.set(longKey, value)
        assert.deepEqual(await second.get(longKey), value)
    })
})

test("shared cache stops returning an entry after its TTL", { skip }, async () => {
    await withDb(async (db) => {
        const cache = await MongoBattleCache.create(db, 25)

        await cache.set("short-lived", cachedBattle("battle-2"))
        await new Promise((resolve) => setTimeout(resolve, 60))

        assert.equal(await cache.get("short-lived"), undefined)
    })
})

test("shared rate limit counters are atomic and visible across instances", { skip }, async () => {
    await withDb(async (db) => {
        const first = await MongoRateLimitStore.create(db, "invoke_minute", 60_000)
        const second = await MongoRateLimitStore.create(db, "invoke_minute", 60_000)

        const results = await Promise.all(
            Array.from({ length: 20 }, () => first.increment("203.0.113.7")),
        )
        assert.deepEqual(
            results.map((result) => result.totalHits).sort((a, b) => a - b),
            Array.from({ length: 20 }, (_, index) => index + 1),
        )

        const next = await second.increment("203.0.113.7")
        assert.equal(next.totalHits, 21)
        assert.ok(next.resetTime.getTime() > Date.now())
    })
})

test("shared rate limit decrement and reset act on one key", { skip }, async () => {
    await withDb(async (db) => {
        const store = await MongoRateLimitStore.create(db, "invoke_hour", 60_000)

        await store.increment("198.51.100.9")
        await store.increment("198.51.100.9")
        await store.decrement("198.51.100.9")
        assert.equal((await store.increment("198.51.100.9")).totalHits, 2)

        await store.resetKey("198.51.100.9")
        assert.equal((await store.increment("198.51.100.9")).totalHits, 1)

        await store.increment("198.51.100.10")
        await store.resetAll()
        assert.equal((await store.increment("198.51.100.10")).totalHits, 1)
    })
})

test("two API instances share the cache and the per-IP limit", { skip }, async () => {
    await withDb(async (db) => {
        const store = new MemoryBattleStore()
        const firstInstance = await createMongoShared(db)
        const secondInstance = await createMongoShared(db)
        const run = async () => runBattle()
        const firstApp = createApp({
            store,
            cache: firstInstance.cache,
            rateLimitStores: firstInstance.rateLimitStores,
            run,
        })
        const secondApp = createApp({
            store,
            cache: secondInstance.cache,
            rateLimitStores: secondInstance.rateLimitStores,
            run,
        })
        const payload = { problem: "Explain a shared response cache" }

        const first = await request(firstApp).post("/api/invoke").send(payload)
        assert.equal(first.status, 200)
        assert.equal(first.body.cached, false)

        const second = await request(secondApp).post("/api/invoke").send(payload)
        assert.equal(second.status, 200)
        assert.equal(second.body.cached, true)
        assert.equal(second.body.battleId, first.body.battleId)

        for (let count = 0; count < 4; count += 1) {
            const allowed = await request(firstApp).post("/api/invoke").send(payload)
            assert.equal(allowed.status, 200)
        }

        const blocked = await request(secondApp).post("/api/invoke").send(payload)
        assert.equal(blocked.status, 429)
        assert.ok(Number(blocked.headers["retry-after"]) > 0)
    })
})
