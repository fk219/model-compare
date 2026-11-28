import type {
    BattleRecord,
    BattleStoreHealth,
    BattleSummary,
    Leaderboard,
    StoreSummary,
} from "../arena/types.js"
import { buildLeaderboard, buildSummary, recentSummaries } from "./aggregate.js"
import type { BattleStore } from "./store.js"

const MAX_RECORDS = 1_000

/**
 * Development and test store. It keeps the same shape as MongoDB so the API is
 * identical, but data disappears on restart. The deployed API uses MongoDB.
 */
export class MemoryBattleStore implements BattleStore {
    readonly kind = "memory" as const
    private entries: BattleRecord[] = []

    async save(record: BattleRecord): Promise<void> {
        this.entries.push(record)
        if (this.entries.length > MAX_RECORDS) {
            this.entries.splice(0, this.entries.length - MAX_RECORDS)
        }
    }

    async list(limit: number): Promise<BattleSummary[]> {
        return recentSummaries(this.entries, limit)
    }

    async records(limit: number): Promise<BattleRecord[]> {
        return [...this.entries]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, Math.max(0, limit))
    }

    async leaderboard(): Promise<Leaderboard> {
        return buildLeaderboard(this.entries, "memory")
    }

    async summary(): Promise<StoreSummary> {
        return buildSummary(this.entries)
    }

    async health(): Promise<BattleStoreHealth> {
        return {
            kind: "memory",
            database: "memory",
            latencyMs: 0,
            degraded: true,
        }
    }

    async close(): Promise<void> {
        this.entries = []
    }
}
