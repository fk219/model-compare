import type {
    BattleRecord,
    BattleStoreHealth,
    BattleSummary,
    Leaderboard,
    StoreSummary,
} from "../arena/types.js"

export interface BattleStore {
    readonly kind: "mongodb" | "memory"
    save(record: BattleRecord): Promise<void>
    list(limit: number): Promise<BattleSummary[]>
    records(limit: number): Promise<BattleRecord[]>
    leaderboard(): Promise<Leaderboard>
    summary(): Promise<StoreSummary>
    health(): Promise<BattleStoreHealth>
    close(): Promise<void>
}
