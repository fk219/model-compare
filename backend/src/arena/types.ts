import type { ArenaModel } from "../ai/models.js"

export type BattleResult = {
    model_1: string
    model_2: string
    solution_1: string
    solution_2: string
    judge: {
        solution_1_score: number
        solution_2_score: number
        solution_1_feedback: string
        solution_2_feedback: string
        winner: string
    }
}

export type UsageMetrics = {
    inputTokens: number | null
    outputTokens: number | null
    totalTokens: number | null
    tokensEstimated: boolean
    costUsd: number | null
}

export type CallMetrics = UsageMetrics & {
    modelId: string
    label: string
    provider: string
    latencyMs: number
    attempts: number
}

export type BattleMetrics = {
    totalMs: number
    solutionA: CallMetrics
    solutionB: CallMetrics
    judge: CallMetrics
}

export type ArenaMode = "openrouter" | "fallback" | "mock"

export type BattleRun = {
    result: BattleResult
    metrics: BattleMetrics
}

export type BattleSource = "invoke" | "stream"

export type BattleRecord = {
    battleId: string
    prompt: string
    mode: ArenaMode
    fighterA: ArenaModel
    fighterB: ArenaModel
    result: BattleResult
    metrics: BattleMetrics
    source: BattleSource
    cacheHit: boolean
    createdAt: string
}

export type BattleContestant = {
    modelId: string
    label: string
    provider: string
    score: number
    won: boolean
    lost: boolean
    tie: boolean
    latencyMs: number
    totalTokens: number | null
    costUsd: number | null
}

export type BattleSummary = {
    battleId: string
    mode: ArenaMode
    fighterA: Pick<ArenaModel, "id" | "label" | "provider">
    fighterB: Pick<ArenaModel, "id" | "label" | "provider">
    scores: {
        solution_1: number
        solution_2: number
    }
    winner: string
    totalMs: number
    source: BattleSource
    createdAt: string
}

export type LeaderboardRow = {
    modelId: string
    label: string
    provider: string
    battles: number
    wins: number
    losses: number
    ties: number
    winRate: number
    avgScore: number
    avgLatencyMs: number
    totalTokens: number
    costUsd: number | null
}

export type Leaderboard = {
    models: LeaderboardRow[]
    totals: {
        battles: number
        models: number
        tokens: number
        costUsd: number | null
    }
    generatedAt: string
    store: "mongodb" | "memory"
}

export type StoreSummary = {
    battles: number
    cacheHits: number
    cacheHitRate: number
    avgLatencyMs: number
    p50LatencyMs: number
    p95LatencyMs: number
    tokens: number
    costUsd: number | null
}

export type BattleStoreHealth = {
    kind: "mongodb" | "memory"
    database: "up" | "memory" | "down"
    latencyMs: number
    degraded: boolean
}

export const toContestants = (record: BattleRecord): BattleContestant[] => {
    const { judge } = record.result
    const corners = [
        {
            model: record.fighterA,
            score: judge.solution_1_score,
            latencyMs: record.metrics.solutionA.latencyMs,
            usage: record.metrics.solutionA,
            won: judge.winner === "solution_1",
            lost: judge.winner === "solution_2",
        },
        {
            model: record.fighterB,
            score: judge.solution_2_score,
            latencyMs: record.metrics.solutionB.latencyMs,
            usage: record.metrics.solutionB,
            won: judge.winner === "solution_2",
            lost: judge.winner === "solution_1",
        },
    ]

    return corners.map(({ model, score, latencyMs, usage, won, lost }) => ({
        modelId: model.id,
        label: model.label,
        provider: model.provider,
        score,
        won,
        lost,
        tie: !won && !lost,
        latencyMs: Math.max(0, Math.round(latencyMs)),
        totalTokens: usage.totalTokens,
        costUsd: usage.costUsd,
    }))
}

export const toBattleSummary = (record: BattleRecord): BattleSummary => ({
    battleId: record.battleId,
    mode: record.mode,
    fighterA: {
        id: record.fighterA.id,
        label: record.fighterA.label,
        provider: record.fighterA.provider,
    },
    fighterB: {
        id: record.fighterB.id,
        label: record.fighterB.label,
        provider: record.fighterB.provider,
    },
    scores: {
        solution_1: record.result.judge.solution_1_score,
        solution_2: record.result.judge.solution_2_score,
    },
    winner: record.result.judge.winner,
    totalMs: record.metrics.totalMs,
    source: record.source,
    createdAt: record.createdAt,
})
