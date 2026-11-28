import { currentArenaMode, runArena } from "../src/ai/arena.js"
import { resolveModelPair } from "../src/ai/models.js"
import { createBattleRecord } from "../src/arena/record.js"
import { createBattleStore } from "../src/data/index.js"
import { CircuitOpenError } from "../src/lib/resilience.js"

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const PROMPTS = [
    "Explain database indexes to a junior developer, including when an index makes a query slower.",
    "A checkout API writes an order and decrements inventory. Describe a failure-safe design and its trade-offs.",
    "Compare optimistic and pessimistic locking for a booking system that has occasional traffic spikes.",
    "Write a code review comment for a function that retries a payment three times without idempotency keys.",
    "You have a two-second p95 latency budget. Diagnose a Node API that is only slow under load.",
    "Explain when a queue is the wrong tool for background work, with one concrete example.",
]

const force = process.argv.includes("--force")
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="))
const limit = limitArg ? Number(limitArg.split("=")[1]) : PROMPTS.length
const prompts = PROMPTS.slice(0, Math.min(PROMPTS.length, Math.max(1, limit)))

const mode = currentArenaMode()
if (mode === "mock") {
    console.error("Refusing to seed the database with mock answers.")
    process.exit(1)
}

const { store, fallbackReason } = await createBattleStore()
if (store.kind !== "mongodb") {
    console.error(`Seeding needs MongoDB. Current store: ${store.kind} (${fallbackReason ?? "no URI"})`)
    await store.close()
    process.exit(1)
}

const pair = resolveModelPair(undefined, undefined)
const existing = await store.records(200)
const knownPrompts = new Set(existing.map((record) => record.prompt))

console.log(`Seeding with ${pair.modelA.label} vs ${pair.modelB.label} (${mode})`)

for (const prompt of prompts) {
    if (!force && knownPrompts.has(prompt)) {
        console.log(`skip: ${prompt.slice(0, 60)}...`)
        continue
    }

    const started = Date.now()
    let run: Awaited<ReturnType<typeof runArena>> | undefined

    for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
            run = await runArena(prompt, pair, mode)
            break
        } catch (error) {
            if (error instanceof CircuitOpenError) {
                const wait = error.retryAfterMs + 3_000
                console.log(`provider cooling down, waiting ${Math.ceil(wait / 1000)}s`)
                await sleep(wait)
                continue
            }

            const status = Number((error as { status?: number })?.status)
            if (status === 429) {
                console.log("rate limited, waiting 45s")
                await sleep(45_000)
                continue
            }

            console.error(`failed: ${prompt.slice(0, 60)}...`)
            console.error(error instanceof Error ? error.message : error)
            break
        }
    }

    if (run) {
        const record = createBattleRecord({ prompt, pair, mode, run, source: "invoke" })
        await store.save(record)
        console.log(
            [
                `saved ${record.battleId.slice(0, 8)}`,
                `${run.result.judge.solution_1_score}-${run.result.judge.solution_2_score}`,
                `${run.metrics.totalMs}ms`,
                `${Math.round((Date.now() - started) / 1000)}s wall`,
                `"${prompt.slice(0, 48)}..."`,
            ].join(" | "),
        )
        // Groq's free tier caps tokens per minute, so space out real battles.
        await sleep(40_000)
    }
}

const board = await store.leaderboard()
console.log(`\nLeaderboard after seeding (${board.totals.battles} battles)`)
for (const row of board.models) {
    console.log(
        `${row.label.padEnd(12)} ${row.wins}-${row.losses}-${row.ties}  winRate=${row.winRate}  avgScore=${row.avgScore}  avgLatency=${row.avgLatencyMs}ms`,
    )
}

await store.close()
