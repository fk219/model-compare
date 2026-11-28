import type {
    BattleRecord,
    BattleSummary,
    Leaderboard,
    LeaderboardRow,
    StoreSummary,
} from "../arena/types.js"
import { toBattleSummary, toContestants } from "../arena/types.js"

const round = (value: number, places = 2) => {
    const factor = 10 ** places
    return Math.round(value * factor) / factor
}

export const buildLeaderboard = (
    records: readonly BattleRecord[],
    store: "mongodb" | "memory",
): Leaderboard => {
    const rows = new Map<string, {
        modelId: string
        label: string
        provider: string
        battles: number
        wins: number
        losses: number
        ties: number
        scoreSum: number
        latencySum: number
        tokens: number
        costUsd: number
        costKnown: boolean
    }>()

    for (const record of records) {
        for (const contestant of toContestants(record)) {
            const existing = rows.get(contestant.modelId) ?? {
                modelId: contestant.modelId,
                label: contestant.label,
                provider: contestant.provider,
                battles: 0,
                wins: 0,
                losses: 0,
                ties: 0,
                scoreSum: 0,
                latencySum: 0,
                tokens: 0,
                costUsd: 0,
                costKnown: false,
            }

            existing.label = contestant.label
            existing.provider = contestant.provider
            existing.battles += 1
            existing.wins += contestant.won ? 1 : 0
            existing.losses += contestant.lost ? 1 : 0
            existing.ties += contestant.tie ? 1 : 0
            existing.scoreSum += contestant.score
            existing.latencySum += contestant.latencyMs
            existing.tokens += contestant.totalTokens ?? 0
            if (contestant.costUsd !== null) {
                existing.costUsd += contestant.costUsd
                existing.costKnown = true
            }

            rows.set(contestant.modelId, existing)
        }
    }

    const models: LeaderboardRow[] = [...rows.values()]
        .map((row) => ({
            modelId: row.modelId,
            label: row.label,
            provider: row.provider,
            battles: row.battles,
            wins: row.wins,
            losses: row.losses,
            ties: row.ties,
            winRate: row.battles === 0 ? 0 : round(row.wins / row.battles, 3),
            avgScore: row.battles === 0 ? 0 : round(row.scoreSum / row.battles, 2),
            avgLatencyMs: row.battles === 0 ? 0 : Math.round(row.latencySum / row.battles),
            totalTokens: row.tokens,
            costUsd: row.costKnown ? round(row.costUsd, 6) : null,
        }))
        .sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || b.avgScore - a.avgScore)

    const tokens = models.reduce((sum, row) => sum + row.totalTokens, 0)
    const costs = models.map((row) => row.costUsd).filter((cost): cost is number => cost !== null)

    return {
        models,
        totals: {
            battles: records.length,
            models: models.length,
            tokens,
            costUsd: costs.length === models.length && costs.length > 0
                ? round(costs.reduce((sum, cost) => sum + cost, 0), 6)
                : null,
        },
        generatedAt: new Date().toISOString(),
        store,
    }
}

const percentile = (sorted: readonly number[], fraction: number): number => {
    if (sorted.length === 0) return 0
    const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)
    return sorted[Math.max(0, index)]
}

export const buildSummary = (records: readonly BattleRecord[]): StoreSummary => {
    const latencies = records.map((record) => record.metrics.totalMs).sort((a, b) => a - b)
    const cacheHits = records.filter((record) => record.cacheHit).length
    const tokens = records.reduce(
        (sum, record) =>
            sum +
            (record.metrics.solutionA.totalTokens ?? 0) +
            (record.metrics.solutionB.totalTokens ?? 0) +
            (record.metrics.judge.totalTokens ?? 0),
        0,
    )
    const costs = records
        .flatMap((record) => [
            record.metrics.solutionA.costUsd,
            record.metrics.solutionB.costUsd,
            record.metrics.judge.costUsd,
        ])
        .filter((cost): cost is number => cost !== null)

    return {
        battles: records.length,
        cacheHits,
        cacheHitRate: records.length === 0 ? 0 : round(cacheHits / records.length, 3),
        avgLatencyMs:
            latencies.length === 0
                ? 0
                : Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length),
        p50LatencyMs: percentile(latencies, 0.5),
        p95LatencyMs: percentile(latencies, 0.95),
        tokens,
        costUsd: costs.length === 0 ? null : round(costs.reduce((sum, cost) => sum + cost, 0), 6),
    }
}

export const recentSummaries = (
    records: readonly BattleRecord[],
    limit: number,
): BattleSummary[] =>
    [...records]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, Math.max(0, limit))
        .map(toBattleSummary)
