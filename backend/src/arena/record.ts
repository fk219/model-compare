import { randomUUID } from "node:crypto"
import type { ArenaMode, BattleRecord, BattleRun, BattleSource } from "./types.js"
import type { ModelPair } from "../ai/models.js"

export const createBattleRecord = (options: {
    prompt: string
    pair: ModelPair
    mode: ArenaMode
    run: BattleRun
    source: BattleSource
    cacheHit?: boolean
}): BattleRecord => ({
    battleId: randomUUID(),
    prompt: options.prompt,
    mode: options.mode,
    fighterA: options.pair.modelA,
    fighterB: options.pair.modelB,
    result: options.run.result,
    metrics: options.run.metrics,
    source: options.source,
    cacheHit: options.cacheHit ?? false,
    createdAt: new Date().toISOString(),
})
