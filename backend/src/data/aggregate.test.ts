import assert from "node:assert/strict"
import test from "node:test"
import type { BattleRecord, BattleRun, CallMetrics } from "../arena/types.js"
import { buildLeaderboard, buildSummary, recentSummaries } from "./aggregate.js"

const modelA = { id: "alpha/model", label: "Alpha", provider: "Alpha" }
const modelB = { id: "beta/model", label: "Beta", provider: "Beta" }

const call = (modelId: string, label: string, provider: string, latencyMs: number): CallMetrics => ({
    modelId,
    label,
    provider,
    latencyMs,
    attempts: 1,
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
    tokensEstimated: false,
    costUsd: null,
})

const record = (
    battleId: string,
    scores: [number, number],
    totalMs: number,
    createdAt: string,
): BattleRecord => {
    const winner = scores[0] > scores[1] ? "solution_1" : scores[1] > scores[0] ? "solution_2" : "tie"
    const run: BattleRun = {
        result: {
            model_1: modelA.label,
            model_2: modelB.label,
            solution_1: "first",
            solution_2: "second",
            judge: {
                solution_1_score: scores[0],
                solution_2_score: scores[1],
                solution_1_feedback: "a",
                solution_2_feedback: "b",
                winner,
            },
        },
        metrics: {
            totalMs,
            solutionA: call(modelA.id, modelA.label, modelA.provider, totalMs / 2),
            solutionB: call(modelB.id, modelB.label, modelB.provider, totalMs / 2),
            judge: call("judge", "Judge", "Test", 100),
        },
    }

    return {
        battleId,
        prompt: `prompt ${battleId}`,
        mode: "fallback",
        fighterA: modelA,
        fighterB: modelB,
        result: run.result,
        metrics: run.metrics,
        source: "invoke",
        cacheHit: battleId === "b3",
        createdAt,
    }
}

const records = [
    record("b1", [9, 7], 1000, "2026-11-28T10:00:00.000Z"),
    record("b2", [8, 6], 2000, "2026-11-28T11:00:00.000Z"),
    record("b3", [5, 9], 3000, "2026-11-28T12:00:00.000Z"),
]

test("leaderboard counts wins, losses and ties per model", () => {
    const board = buildLeaderboard(records, "memory")
    const alpha = board.models.find((row) => row.modelId === modelA.id)
    const beta = board.models.find((row) => row.modelId === modelB.id)

    assert.ok(alpha)
    assert.ok(beta)
    assert.equal(alpha.battles, 3)
    assert.equal(alpha.wins, 2)
    assert.equal(alpha.losses, 1)
    assert.equal(alpha.ties, 0)
    assert.equal(alpha.avgScore, 7.33)
    assert.equal(beta.wins, 1)
    assert.equal(beta.losses, 2)
    assert.equal(board.models[0].modelId, modelA.id)
})

test("leaderboard totals include battles, models and tokens", () => {
    const board = buildLeaderboard(records, "memory")

    assert.equal(board.totals.battles, 3)
    assert.equal(board.totals.models, 2)
    assert.equal(board.totals.tokens, 900)
    assert.equal(board.totals.costUsd, null)
    assert.equal(board.store, "memory")
})

test("summary reports cache hits, latency percentiles and tokens", () => {
    const summary = buildSummary(records)

    assert.equal(summary.battles, 3)
    assert.equal(summary.cacheHits, 1)
    assert.equal(summary.cacheHitRate, 0.333)
    assert.equal(summary.avgLatencyMs, 2000)
    assert.equal(summary.p50LatencyMs, 2000)
    assert.equal(summary.p95LatencyMs, 3000)
    assert.equal(summary.tokens, 1350)
})

test("recent summaries are newest first and never include the prompt", () => {
    const recent = recentSummaries(records, 2)

    assert.equal(recent.length, 2)
    assert.equal(recent[0].battleId, "b3")
    assert.equal(recent[1].battleId, "b2")
    assert.equal("prompt" in recent[0], false)
    assert.equal(recent[0].winner, "solution_2")
})
