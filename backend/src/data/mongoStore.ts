import { MongoClient, type Collection, type Db } from "mongodb"
import type {
    BattleContestant,
    BattleRecord,
    BattleStoreHealth,
    BattleSummary,
    Leaderboard,
    LeaderboardRow,
    StoreSummary,
} from "../arena/types.js"
import { toContestants } from "../arena/types.js"
import { buildSummary } from "./aggregate.js"
import type { BattleStore } from "./store.js"

type BattleDocument = Omit<BattleRecord, "createdAt"> & {
    createdAt: Date
    contestants: BattleContestant[]
}

type LeaderboardDocument = {
    _id: string
    label: string
    provider: string
    battles: number
    wins: number
    losses: number
    ties: number
    scoreSum: number
    latencySum: number
    tokens: number
    costSum: number
    costCount: number
}

const round = (value: number, places = 2) => {
    const factor = 10 ** places
    return Math.round(value * factor) / factor
}

const RETENTION_DAYS = 180

export class MongoBattleStore implements BattleStore {
    readonly kind = "mongodb" as const
    private readonly client: MongoClient
    private readonly db: Db
    private readonly battles: Collection<BattleDocument>

    private constructor(client: MongoClient, db: Db) {
        this.client = client
        this.db = db
        this.battles = db.collection<BattleDocument>("battles")
    }

    static async connect(uri: string, databaseName: string): Promise<MongoBattleStore> {
        const client = new MongoClient(uri, {
            serverSelectionTimeoutMS: 8_000,
            connectTimeoutMS: 8_000,
        })

        await client.connect()
        const db = client.db(databaseName)
        await db.command({ ping: 1 })

        const store = new MongoBattleStore(client, db)
        await store.ensureIndexes()
        return store
    }

    private async ensureIndexes(): Promise<void> {
        await Promise.all([
            this.battles.createIndex({ battleId: 1 }, { unique: true }),
            this.battles.createIndex({ createdAt: -1 }),
            this.battles.createIndex({ "contestants.modelId": 1 }),
            this.battles.createIndex(
                { createdAt: 1 },
                { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60, name: "battle_retention" },
            ),
        ])
    }

    async save(record: BattleRecord): Promise<void> {
        await this.battles.insertOne({
            ...record,
            createdAt: new Date(record.createdAt),
            contestants: toContestants(record),
        })
    }

    async list(limit: number): Promise<BattleSummary[]> {
        const rows = await this.battles
            .find(
                {},
                {
                    projection: {
                        battleId: 1,
                        mode: 1,
                        fighterA: 1,
                        fighterB: 1,
                        "result.judge.solution_1_score": 1,
                        "result.judge.solution_2_score": 1,
                        "result.judge.winner": 1,
                        "metrics.totalMs": 1,
                        source: 1,
                        createdAt: 1,
                    },
                },
            )
            .sort({ createdAt: -1 })
            .limit(Math.min(50, Math.max(0, limit)))
            .toArray()

        return rows.map((row) => ({
            battleId: row.battleId,
            mode: row.mode,
            fighterA: {
                id: row.fighterA.id,
                label: row.fighterA.label,
                provider: row.fighterA.provider,
            },
            fighterB: {
                id: row.fighterB.id,
                label: row.fighterB.label,
                provider: row.fighterB.provider,
            },
            scores: {
                solution_1: row.result.judge.solution_1_score,
                solution_2: row.result.judge.solution_2_score,
            },
            winner: row.result.judge.winner,
            totalMs: row.metrics.totalMs,
            source: row.source,
            createdAt: row.createdAt.toISOString(),
        }))
    }

    async records(limit: number): Promise<BattleRecord[]> {
        const rows = await this.battles
            .find({})
            .sort({ createdAt: -1 })
            .limit(Math.min(200, Math.max(1, limit)))
            .toArray()

        return rows.map((row) => {
            const { _id, contestants, ...record } = row
            return {
                ...record,
                createdAt: row.createdAt.toISOString(),
            }
        })
    }

    async leaderboard(): Promise<Leaderboard> {
        const rows = await this.battles
            .aggregate<LeaderboardDocument>([
                { $unwind: "$contestants" },
                {
                    $group: {
                        _id: "$contestants.modelId",
                        label: { $last: "$contestants.label" },
                        provider: { $last: "$contestants.provider" },
                        battles: { $sum: 1 },
                        wins: { $sum: { $cond: ["$contestants.won", 1, 0] } },
                        losses: { $sum: { $cond: ["$contestants.lost", 1, 0] } },
                        ties: { $sum: { $cond: ["$contestants.tie", 1, 0] } },
                        scoreSum: { $sum: "$contestants.score" },
                        latencySum: { $sum: "$contestants.latencyMs" },
                        tokens: { $sum: { $ifNull: ["$contestants.totalTokens", 0] } },
                        costSum: { $sum: { $ifNull: ["$contestants.costUsd", 0] } },
                        costCount: {
                            $sum: { $cond: [{ $eq: [{ $type: "$contestants.costUsd" }, "double"] }, 1, 0] },
                        },
                    },
                },
                { $sort: { wins: -1, battles: -1, scoreSum: -1 } },
            ])
            .toArray()

        const models: LeaderboardRow[] = rows.map((row) => ({
            modelId: row._id,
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
            costUsd: row.costCount > 0 ? round(row.costSum, 6) : null,
        }))

        const battleCount = await this.battles.countDocuments()
        const tokens = models.reduce((sum, row) => sum + row.totalTokens, 0)
        const costs = models.map((row) => row.costUsd).filter((cost): cost is number => cost !== null)

        return {
            models,
            totals: {
                battles: battleCount,
                models: models.length,
                tokens,
                costUsd: costs.length > 0 ? round(costs.reduce((sum, cost) => sum + cost, 0), 6) : null,
            },
            generatedAt: new Date().toISOString(),
            store: "mongodb",
        }
    }

    async summary(): Promise<StoreSummary> {
        const [totals] = await this.battles
            .aggregate<{
                battles: number
                cacheHits: number
                avgLatencyMs: number
                tokens: number
                costSum: number
                costCount: number
            }>([
                {
                    $group: {
                        _id: null,
                        battles: { $sum: 1 },
                        cacheHits: { $sum: { $cond: ["$cacheHit", 1, 0] } },
                        avgLatencyMs: { $avg: "$metrics.totalMs" },
                        tokens: {
                            $sum: {
                                $add: [
                                    { $ifNull: ["$metrics.solutionA.totalTokens", 0] },
                                    { $ifNull: ["$metrics.solutionB.totalTokens", 0] },
                                    { $ifNull: ["$metrics.judge.totalTokens", 0] },
                                ],
                            },
                        },
                        costSum: {
                            $sum: {
                                $add: [
                                    { $ifNull: ["$metrics.solutionA.costUsd", 0] },
                                    { $ifNull: ["$metrics.solutionB.costUsd", 0] },
                                    { $ifNull: ["$metrics.judge.costUsd", 0] },
                                ],
                            },
                        },
                        costCount: {
                            $sum: {
                                $cond: [
                                    {
                                        $or: [
                                            { $ne: [{ $type: "$metrics.solutionA.costUsd" }, "null"] },
                                            { $ne: [{ $type: "$metrics.solutionB.costUsd" }, "null"] },
                                            { $ne: [{ $type: "$metrics.judge.costUsd" }, "null"] },
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },
                    },
                },
            ])
            .toArray()

        if (!totals) return buildSummary([])

        const recent = await this.battles
            .find({}, { projection: { "metrics.totalMs": 1 } })
            .sort({ createdAt: -1 })
            .limit(500)
            .toArray()

        const latencies = recent.map((row) => row.metrics.totalMs).sort((a, b) => a - b)
        const percentile = (fraction: number) => {
            if (latencies.length === 0) return 0
            const index = Math.min(latencies.length - 1, Math.ceil(latencies.length * fraction) - 1)
            return latencies[Math.max(0, index)]
        }

        return {
            battles: totals.battles,
            cacheHits: totals.cacheHits,
            cacheHitRate: totals.battles === 0 ? 0 : round(totals.cacheHits / totals.battles, 3),
            avgLatencyMs: Math.round(totals.avgLatencyMs ?? 0),
            p50LatencyMs: percentile(0.5),
            p95LatencyMs: percentile(0.95),
            tokens: totals.tokens,
            costUsd: totals.costCount > 0 ? round(totals.costSum, 6) : null,
        }
    }

    async health(): Promise<BattleStoreHealth> {
        const started = performance.now()
        try {
            await this.battles.estimatedDocumentCount()
            return {
                kind: "mongodb",
                database: "up",
                latencyMs: Math.round(performance.now() - started),
                degraded: false,
            }
        } catch {
            return {
                kind: "mongodb",
                database: "down",
                latencyMs: Math.round(performance.now() - started),
                degraded: true,
            }
        }
    }

    async close(): Promise<void> {
        await this.client.close()
    }

    get databaseName(): string {
        return this.db.databaseName
    }

    get database(): Db {
        return this.db
    }
}
