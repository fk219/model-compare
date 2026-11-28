import assert from "node:assert/strict"
import type { AddressInfo } from "node:net"
import test from "node:test"
import request from "supertest"
import { createApp } from "./app.js"
import type { BattleRun } from "./arena/types.js"
import { MemoryBattleStore } from "./data/memoryStore.js"
import { CircuitBreakerRegistry } from "./lib/resilience.js"

const modelA = { id: "alpha/model", label: "Alpha", provider: "Alpha" }
const modelB = { id: "beta/model", label: "Beta", provider: "Beta" }

const makeRun = (
    prompt: string,
    pair: { modelA: typeof modelA; modelB: typeof modelB } = { modelA, modelB },
): BattleRun => ({
    result: {
        model_1: pair.modelA.label,
        model_2: pair.modelB.label,
        solution_1: `First answer to ${prompt}`,
        solution_2: `Second answer to ${prompt}`,
        judge: {
            solution_1_score: 9,
            solution_2_score: 7,
            solution_1_feedback: "More specific.",
            solution_2_feedback: "Less specific.",
            winner: "solution_1",
        },
    },
    metrics: {
        totalMs: 120,
        solutionA: {
            modelId: modelA.id,
            label: modelA.label,
            provider: modelA.provider,
            latencyMs: 50,
            attempts: 1,
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: null,
        },
        solutionB: {
            modelId: modelB.id,
            label: modelB.label,
            provider: modelB.provider,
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

const build = () => {
    const store = new MemoryBattleStore()
    const app = createApp({
        store,
        enableRateLimit: false,
        registry: new CircuitBreakerRegistry(),
        run: async (prompt, pair) => makeRun(prompt, pair),
        stream: async (prompt, pair, _mode, hooks) => {
            hooks.onToken?.("a", "First ")
            hooks.onToken?.("b", "Second ")
            hooks.onJudgeStart?.()
            return makeRun(prompt, pair)
        },
    })

    return { app, store }
}

test("invoke persists a battle and returns its id", async () => {
    const { app, store } = build()
    const response = await request(app)
        .post("/api/invoke")
        .send({ problem: "Explain indexes", modelA: modelA.id, modelB: modelB.id })

    assert.equal(response.status, 200)
    assert.equal(response.body.success, true)
    assert.equal(response.body.cached, false)
    assert.equal(response.body.persisted, true)
    assert.equal(typeof response.body.battleId, "string")
    assert.equal(response.body.result.judge.winner, "solution_1")

    const board = await store.leaderboard()
    assert.equal(board.totals.battles, 1)
    assert.equal(board.models[0].wins, 1)
})

test("repeating the same bout is served from the cache without a new record", async () => {
    const { app, store } = build()
    const payload = { problem: "Explain indexes", modelA: modelA.id, modelB: modelB.id }

    const first = await request(app).post("/api/invoke").send(payload)
    const second = await request(app).post("/api/invoke").send(payload)

    assert.equal(first.body.cached, false)
    assert.equal(second.body.cached, true)
    assert.equal(second.body.battleId, first.body.battleId)

    const board = await store.leaderboard()
    assert.equal(board.totals.battles, 1)
})

test("rejects an empty prompt", async () => {
    const { app } = build()
    const response = await request(app).post("/api/invoke").send({ problem: "   " })

    assert.equal(response.status, 400)
    assert.equal(response.body.code, "INVALID_PROMPT")
})

test("leaderboard and recent battles are public read models", async () => {
    const { app } = build()
    await request(app).post("/api/invoke").send({ problem: "Explain indexes" })

    const board = await request(app).get("/api/leaderboard")
    assert.equal(board.status, 200)
    assert.equal(board.body.models.length, 2)
    assert.equal(board.body.store, "memory")

    const battles = await request(app).get("/api/battles?limit=5")
    assert.equal(battles.status, 200)
    assert.equal(battles.body.battles.length, 1)
    assert.equal("prompt" in battles.body.battles[0], false)
    assert.equal(battles.body.battles[0].fighterA.label, "Cohere")
    assert.equal(battles.body.battles[0].fighterB.label, "Groq")
})

test("readiness reports the active store", async () => {
    const { app } = build()
    const response = await request(app).get("/health/ready")

    assert.equal(response.status, 200)
    assert.equal(response.body.database, "memory")
    assert.equal(response.body.store, "memory")
    assert.equal(response.body.degraded, true)
})

test("the stream endpoint emits tokens, a judge phase and a done event", async () => {
    const { app } = build()
    const server = app.listen(0)
    const { port } = server.address() as AddressInfo

    try {
        const response = await fetch(`http://127.0.0.1:${port}/api/battle/stream`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ problem: "Explain indexes" }),
        })

        assert.equal(response.status, 200)
        const body = await response.text()

        assert.match(body, /event: start/)
        assert.match(body, /event: token/)
        assert.match(body, /event: judge/)
        assert.match(body, /event: done/)
        assert.match(body, /"winner":"solution_1"/)
    } finally {
        server.close()
    }
})
