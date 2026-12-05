import { createApp } from "../src/app.js"
import config from "../src/config/config.js"
import { MongoBattleCache } from "../src/data/mongoCache.js"
import { MongoBattleStore } from "../src/data/mongoStore.js"
import type { BattleRun } from "../src/arena/types.js"

const REQUESTS = Number(process.env.LOAD_REQUESTS ?? 300)
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY ?? 10)

const runResult: BattleRun = {
    result: {
        model_1: "Cohere",
        model_2: "Groq",
        solution_1: "A cached answer from the red corner.",
        solution_2: "A cached answer from the blue corner.",
        judge: {
            solution_1_score: 8,
            solution_2_score: 8,
            solution_1_feedback: "Clear and complete.",
            solution_2_feedback: "Clear and complete.",
            winner: "tie",
        },
    },
    metrics: {
        totalMs: 1,
        solutionA: {
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: 0.00001,
            modelId: "cohere",
            label: "Cohere",
            provider: "Cohere",
            latencyMs: 1,
            attempts: 1,
        },
        solutionB: {
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: 0.00001,
            modelId: "groq",
            label: "Groq",
            provider: "Groq",
            latencyMs: 1,
            attempts: 1,
        },
        judge: {
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            tokensEstimated: false,
            costUsd: 0.00001,
            modelId: "groq",
            label: "Groq",
            provider: "Groq",
            latencyMs: 1,
            attempts: 1,
        },
    },
}

const percentile = (sorted: number[], p: number) => {
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
    return sorted[index]
}

const main = async () => {
    if (!config.MONGODB_URI) {
        throw new Error("MONGODB_URI is required for the shared-cache load test")
    }

    // Use a disposable database so the benchmark never touches arena records.
    const databaseName = `mc_load_${Date.now().toString(36)}`
    const store = await MongoBattleStore.connect(config.MONGODB_URI, databaseName)
    const cache = await MongoBattleCache.create(store.database)

    try {
        const app = createApp({
            store,
            cache,
            enableRateLimit: false,
            run: async () => runResult,
        })

        const server = app.listen(0, "127.0.0.1")
        await new Promise<void>((resolve) => server.once("listening", () => resolve()))
        const address = server.address()
        if (!address || typeof address === "string") throw new Error("No load-test address")
        const url = `http://127.0.0.1:${address.port}/api/invoke`
        const payload = JSON.stringify({ problem: "Explain why a retry uses jitter. One sentence." })

        const call = async (expectCached = true) => {
            const started = performance.now()
            const response = await fetch(url, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: payload,
            })
            const text = await response.text()
            const elapsed = performance.now() - started
            if (!response.ok) {
                throw new Error(`Load request failed: ${response.status} ${text.slice(0, 120)}`)
            }
            if (expectCached && !text.includes('"cached":true')) {
                throw new Error(`Load request was not served from cache: ${text.slice(0, 240)}`)
            }
            return elapsed
        }

        await call(false)

        const latencies: number[] = []
        let next = 0
        const worker = async () => {
            while (next < REQUESTS) {
                next += 1
                latencies.push(await call())
            }
        }

        const started = performance.now()
        await Promise.all(Array.from({ length: CONCURRENCY }, worker))
        const wallMs = performance.now() - started
        latencies.sort((a, b) => a - b)

        console.log(
            JSON.stringify(
                {
                    cache: "mongodb",
                    requests: REQUESTS,
                    concurrency: CONCURRENCY,
                    wallMs: Number(wallMs.toFixed(1)),
                    requestsPerSecond: Number(((REQUESTS / wallMs) * 1000).toFixed(1)),
                    p50Ms: Number(percentile(latencies, 50).toFixed(2)),
                    p95Ms: Number(percentile(latencies, 95).toFixed(2)),
                    p99Ms: Number(percentile(latencies, 99).toFixed(2)),
                    maxMs: Number(latencies[latencies.length - 1].toFixed(2)),
                },
                null,
                2,
            ),
        )

        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        )
    } finally {
        await store.database.dropDatabase().catch(() => undefined)
        await store.close()
    }
}

await main()
