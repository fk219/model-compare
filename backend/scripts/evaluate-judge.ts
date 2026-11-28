import { writeFile } from "node:fs/promises"
import { currentArenaMode } from "../src/ai/arena.js"
import { judgeAnswers } from "../src/ai/judge.runner.js"
import type { BattleRecord } from "../src/arena/types.js"
import { createBattleStore } from "../src/data/index.js"

const limitArg = process.argv.find((arg) => arg.startsWith("--limit="))
const limit = limitArg ? Number(limitArg.split("=")[1]) : 8
const mode = currentArenaMode()

if (mode === "mock") {
    console.error("Refusing to evaluate a mock judge.")
    process.exit(1)
}

const { store, fallbackReason } = await createBattleStore()
if (store.kind !== "mongodb") {
    console.error(`Evaluation needs MongoDB. Current store: ${store.kind} (${fallbackReason ?? "no URI"})`)
    await store.close()
    process.exit(1)
}

const records = (await store.records(limit)).filter((record) => record.mode !== "mock")

if (records.length === 0) {
    console.error("No stored battles to evaluate. Run `npm run seed` first.")
    await store.close()
    process.exit(1)
}

const swapWinner = (winner: string) =>
    winner === "solution_1" ? "solution_2" : winner === "solution_2" ? "solution_1" : "tie"

type Row = {
    battleId: string
    fighterA: string
    fighterB: string
    originalWinner: string
    swappedWinner: string
    mappedWinner: string
    winnerMatch: boolean
    scoreDeltaA: number
    scoreDeltaB: number
    firstPositionPicked: number
    swappedLatencyMs: number
    swappedScores: [number, number]
}

const rows: Row[] = []
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const judgeWithBackoff = async (input: Parameters<typeof judgeAnswers>[0]) => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
        try {
            return await judgeAnswers(input, mode, undefined, { attempts: 1 })
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            if (attempt < 5 && /429|rate limit|too many requests/i.test(message)) {
                console.log("judge rate limited, waiting 35s")
                await sleep(35_000)
                continue
            }
            throw error
        }
    }

    throw new Error("Judge kept hitting its rate limit")
}

for (const record of records) {
    await evaluateOne(record)
    await sleep(15_000)
}

async function evaluateOne(record: BattleRecord) {
    const judge = record.result.judge
    const swapped = await judgeWithBackoff(
        {
            problem: record.prompt,
            solution_1: record.result.solution_2,
            solution_2: record.result.solution_1,
            model_1: record.fighterB.label,
            model_2: record.fighterA.label,
        },
    )

    const mappedWinner = swapWinner(swapped.result.winner)
    const scoreDeltaA = Math.abs(judge.solution_1_score - swapped.result.solution_2_score)
    const scoreDeltaB = Math.abs(judge.solution_2_score - swapped.result.solution_1_score)
    const firstPositionPicked =
        (judge.winner === "solution_1" ? 1 : 0) + (swapped.result.winner === "solution_1" ? 1 : 0)

    rows.push({
        battleId: record.battleId,
        fighterA: record.fighterA.label,
        fighterB: record.fighterB.label,
        originalWinner: judge.winner,
        swappedWinner: swapped.result.winner,
        mappedWinner,
        winnerMatch: judge.winner === mappedWinner,
        scoreDeltaA,
        scoreDeltaB,
        firstPositionPicked,
        swappedLatencyMs: swapped.metrics.latencyMs,
        swappedScores: [swapped.result.solution_1_score, swapped.result.solution_2_score],
    })

    console.log(
        `evaluated ${record.battleId.slice(0, 8)} match=${judge.winner === mappedWinner} deltas=${scoreDeltaA.toFixed(1)}/${scoreDeltaB.toFixed(1)}`,
    )
}

const winnerMatches = rows.filter((row) => row.winnerMatch).length
const meanDelta =
    rows.reduce((sum, row) => sum + row.scoreDeltaA + row.scoreDeltaB, 0) / (rows.length * 2)
const firstPositionPicks = rows.reduce((sum, row) => sum + row.firstPositionPicked, 0)
const firstPositionRate = firstPositionPicks / (rows.length * 2)
const swapAgreement = winnerMatches / rows.length
const avgLatency = Math.round(
    rows.reduce((sum, row) => sum + row.swappedLatencyMs, 0) / rows.length,
)

const generatedAt = new Date().toISOString()
const summary = {
    generatedAt,
    judgeMode: mode,
    battles: rows.length,
    winnerAgreement: Number(swapAgreement.toFixed(3)),
    meanAbsoluteScoreDelta: Number(meanDelta.toFixed(2)),
    firstPositionRate: Number(firstPositionRate.toFixed(3)),
    avgJudgeLatencyMs: avgLatency,
    rows,
}

const markdown = `# Judge evaluation

Generated ${generatedAt} by \`npm run eval:judge\`.

This is a position-bias and score-stability check, not a benchmark of model quality. Each stored battle is re-judged with the two answers swapped. A fair judge should reach the same decision after the swap (with the winner mapped back), and each answer's score should stay close.

## Summary

| Metric | Result |
|---|---:|
| Stored battles re-judged | ${rows.length} |
| Winner agreement after swap | ${(swapAgreement * 100).toFixed(1)}% (${winnerMatches}/${rows.length}) |
| Mean absolute score change | ${meanDelta.toFixed(2)} points |
| Judge picked the first-position answer | ${(firstPositionRate * 100).toFixed(1)}% of ${rows.length * 2} judgments |
| Average swapped-judge latency | ${avgLatency} ms |
| Judge mode | ${mode} |

## Per battle

| Bout | Fighters | Original winner | Winner after swap (mapped) | Agree | Score change A / B |
|---|---|---|---|---:|---:|
${rows
    .map(
        (row, index) =>
            `| ${index + 1} | ${row.fighterA} vs ${row.fighterB} | ${row.originalWinner} | ${row.mappedWinner} | ${row.winnerMatch ? "yes" : "no"} | ${row.scoreDeltaA.toFixed(1)} / ${row.scoreDeltaB.toFixed(1)} |`,
    )
    .join("\n")}

## Caveats

- The first judgment is the verdict stored when the battle ran, not a fresh same-order run. The judge model or its version may have changed since.
- The sample is small and comes from real fallback-mode battles. It says nothing about answer quality beyond this judge.
- Score scales are not calibrated. A two-point shift is not twice as bad as a one-point shift.
`

const markdownUrl = new URL("../../docs/judge-evaluation.md", import.meta.url)
const jsonUrl = new URL("../../docs/judge-evaluation.json", import.meta.url)

await writeFile(markdownUrl, markdown, "utf8")
await writeFile(jsonUrl, JSON.stringify(summary, null, 2), "utf8")

console.log(`\nWinner agreement: ${(swapAgreement * 100).toFixed(1)}%`)
console.log(`Mean absolute score change: ${meanDelta.toFixed(2)}`)
console.log(`First-position rate: ${(firstPositionRate * 100).toFixed(1)}%`)
console.log("Wrote docs/judge-evaluation.md and docs/judge-evaluation.json")

await store.close()
