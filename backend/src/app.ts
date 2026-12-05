import { randomUUID } from "node:crypto"
import express, { type NextFunction, type Request, type Response } from "express"
import cors from "cors"
import helmet from "helmet"
import compression from "compression"
import { currentArenaMode, runArena, streamArena, type ArenaStreamHooks } from "./ai/arena.js"
import { buildModelsResponse, resolveModelPair } from "./ai/models.js"
import { JUDGE_MODEL_ID } from "./ai/models.js"
import { createBattleRecord } from "./arena/record.js"
import type { ArenaMode, BattleRecord, BattleRun } from "./arena/types.js"
import type { BattleCache, CachedBattle } from "./arena/cache.js"
import type { BattleStore } from "./data/store.js"
import { MemoryBattleCache } from "./data/memoryCache.js"
import { createInvokeLimiter, INVOKE_LIMITS } from "./lib/rateLimit.js"
import { buildBattleCacheKey, validatePrompt } from "./lib/prompt.js"
import {
    CircuitOpenError,
    circuitRegistry,
    type CircuitBreakerRegistry,
} from "./lib/resilience.js"
import { SseChannel } from "./lib/sse.js"
import { UpstreamTimeoutError, withTimeout } from "./lib/timeout.js"
import type { Store } from "express-rate-limit"

const INVOKE_TIMEOUT_MS = 60_000

export type AppDependencies = {
    store: BattleStore
    run?: (prompt: string, pair: ReturnType<typeof resolveModelPair>, mode: ArenaMode) => Promise<BattleRun>
    stream?: (
        prompt: string,
        pair: ReturnType<typeof resolveModelPair>,
        mode: ArenaMode,
        hooks: ArenaStreamHooks,
    ) => Promise<BattleRun>
    enableRateLimit?: boolean
    cache?: BattleCache
    rateLimitStores?: {
        minute?: Store
        hour?: Store
    }
    registry?: CircuitBreakerRegistry
}

const allowedOrigins = (process.env.CORS_ORIGINS || [
    "http://localhost:5172",
    "http://localhost:5173",
    "https://modelcompare.furqankhan.dev",
].join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)

const readLimit = (value: unknown, fallback: number, max: number): number => {
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) return fallback
    return Math.min(max, Math.max(1, Math.floor(numeric)))
}

const persist = async (store: BattleStore, record: BattleRecord): Promise<boolean> => {
    try {
        await store.save(record)
        return true
    } catch (error) {
        // A database hiccup must not throw away a finished bout.
        console.error(`Could not persist battle ${record.battleId}:`, error)
        return false
    }
}

const readCachedBattle = async (
    cache: BattleCache,
    key: string,
): Promise<CachedBattle | undefined> => {
    try {
        return await cache.get(key)
    } catch (error) {
        // A cache outage must not take the arena down; run the bout instead.
        console.error("Response cache read failed:", error)
        return undefined
    }
}

const rememberBattle = async (cache: BattleCache, key: string, value: CachedBattle) => {
    try {
        await cache.set(key, value)
    } catch (error) {
        console.error("Response cache write failed:", error)
    }
}

const errorPayload = (error: unknown) => {
    if (error instanceof UpstreamTimeoutError) {
        return {
            status: 504,
            body: {
                error: "The bout timed out. The models took too long, so try a shorter prompt.",
                code: "TIMEOUT",
            },
        }
    }

    if (error instanceof CircuitOpenError) {
        return {
            status: 503,
            body: {
                error: "A model provider is cooling down after repeated failures. Try again shortly.",
                code: "PROVIDER_CIRCUIT_OPEN",
                retryAfter: Math.ceil(error.retryAfterMs / 1000),
            },
        }
    }

    const detail =
        process.env.NODE_ENV === "production"
            ? "A model provider failed. Try again shortly."
            : error instanceof Error
              ? error.message
              : "Something went wrong in the arena"

    return {
        status: 500,
        body: {
            error: detail,
            code: "BATTLE_FAILED",
        },
    }
}

export const createApp = (dependencies: AppDependencies) => {
    const {
        store,
        run = (prompt, pair, mode) => runArena(prompt, pair, mode, dependencies.registry),
        stream = (prompt, pair, mode, hooks) =>
            streamArena(prompt, pair, mode, hooks, dependencies.registry),
        enableRateLimit = true,
        cache = new MemoryBattleCache(),
        rateLimitStores,
        registry = circuitRegistry,
    } = dependencies

    const app = express()

    const limiterChain = enableRateLimit
        ? [
              createInvokeLimiter(
                  INVOKE_LIMITS.minute.windowMs,
                  INVOKE_LIMITS.minute.limit,
                  rateLimitStores?.minute,
              ),
              createInvokeLimiter(
                  INVOKE_LIMITS.hour.windowMs,
                  INVOKE_LIMITS.hour.limit,
                  rateLimitStores?.hour,
              ),
          ]
        : []

    app.set("trust proxy", 1)
    app.disable("x-powered-by")
    app.use(helmet())
    app.use(compression())
    app.use(
        cors({
            origin: allowedOrigins,
            methods: ["GET", "POST"],
            credentials: true,
        }),
    )
    app.use(express.json({ limit: "16kb" }))
    app.use((request, response, next) => {
        const requestId = request.header("x-request-id") ?? randomUUID()
        const started = performance.now()
        response.setHeader("X-Request-Id", requestId)
        response.locals.requestId = requestId

        response.on("finish", () => {
            const duration = Math.round(performance.now() - started)
            console.log(
                `${request.method} ${request.path} ${response.statusCode} ${duration}ms ${requestId}`,
            )
        })

        next()
    })

    app.get("/", (_request, response) => {
        response.send("API is up and running")
    })

    app.get("/health", (_request, response) => {
        response.status(200).json({
            ok: true,
            uptime: Math.round(process.uptime()),
        })
    })

    app.get("/health/ready", async (_request, response) => {
        const health = await store.health()
        const ready = health.database !== "down"

        response.status(ready ? 200 : 503).json({
            ok: ready,
            database: health.database,
            store: health.kind,
            degraded: health.degraded,
            latencyMs: health.latencyMs,
        })
    })

    app.get("/api/models", (_request, response) => {
        response.status(200).json({
            ...buildModelsResponse(),
            arena: currentArenaMode(),
            judge: currentArenaMode() === "openrouter" ? JUDGE_MODEL_ID : "groq",
        })
    })

    app.get("/api/leaderboard", async (_request, response, next) => {
        try {
            response.status(200).json(await store.leaderboard())
        } catch (error) {
            next(error)
        }
    })

    app.get("/api/battles", async (request, response, next) => {
        try {
            const limit = readLimit(request.query.limit, 8, 30)
            response.status(200).json({
                battles: await store.list(limit),
            })
        } catch (error) {
            next(error)
        }
    })

    app.get("/api/metrics", async (_request, response, next) => {
        try {
            response.status(200).json({
                uptimeSeconds: Math.round(process.uptime()),
                mode: currentArenaMode(),
                store: store.kind,
                judgeModel: currentArenaMode() === "openrouter" ? JUDGE_MODEL_ID : "groq",
                cache: {
                    kind: cache.kind,
                    entries: await cache.size(),
                    maxEntries: cache.maxEntries,
                    ttlMs: cache.ttlMs,
                },
                circuits: registry.snapshot(),
                summary: await store.summary(),
            })
        } catch (error) {
            next(error)
        }
    })

    app.post("/api/invoke", limiterChain, async (request: Request, response: Response) => {
        const body = (request.body ?? {}) as {
            problem?: unknown
            modelA?: unknown
            modelB?: unknown
        }
        const validation = validatePrompt(body.problem)

        if (!validation.ok) {
            return response.status(400).json({
                error: validation.error,
                code: validation.code,
            })
        }

        const { prompt } = validation
        const pair = resolveModelPair(body.modelA, body.modelB)
        const mode = currentArenaMode()
        const cacheKey = `${buildBattleCacheKey(prompt, pair.modelA.id, pair.modelB.id)}::${mode}`
        const cached = await readCachedBattle(cache, cacheKey)

        if (cached) {
            return response.status(200).json({
                message: "Graph Executed Successfully!",
                success: true,
                cached: true,
                persisted: cached.persisted,
                battleId: cached.battleId,
                result: cached.result,
                metrics: cached.metrics,
            })
        }

        try {
            const runResult = await withTimeout(run(prompt, pair, mode), INVOKE_TIMEOUT_MS)
            const record = createBattleRecord({
                prompt,
                pair,
                mode,
                run: runResult,
                source: "invoke",
            })
            const persisted = await persist(store, record)

            await rememberBattle(cache, cacheKey, {
                ...runResult,
                battleId: record.battleId,
                persisted,
            })

            return response.status(200).json({
                message: "Graph Executed Successfully!",
                success: true,
                cached: false,
                persisted,
                battleId: record.battleId,
                result: runResult.result,
                metrics: runResult.metrics,
            })
        } catch (error: unknown) {
            const payload = errorPayload(error)
            console.error("Arena error:", error)
            return response.status(payload.status).json(payload.body)
        }
    })

    app.post("/api/battle/stream", limiterChain, async (request: Request, response: Response) => {
        const body = (request.body ?? {}) as {
            problem?: unknown
            modelA?: unknown
            modelB?: unknown
        }
        const validation = validatePrompt(body.problem)

        if (!validation.ok) {
            return response.status(400).json({
                error: validation.error,
                code: validation.code,
            })
        }

        const { prompt } = validation
        const pair = resolveModelPair(body.modelA, body.modelB)
        const mode = currentArenaMode()
        const cacheKey = `${buildBattleCacheKey(prompt, pair.modelA.id, pair.modelB.id)}::${mode}`
        const cached = await readCachedBattle(cache, cacheKey)
        const channel = new SseChannel(response)

        channel.send("start", {
            battleId: cached?.battleId ?? randomUUID(),
            mode,
            cached: Boolean(cached),
            models: {
                a: pair.modelA,
                b: pair.modelB,
            },
        })

        if (cached) {
            channel.send("done", {
                battleId: cached.battleId,
                persisted: cached.persisted,
                cached: true,
                result: cached.result,
                metrics: cached.metrics,
            })
            channel.close()
            return
        }

        const battleId = randomUUID()

        try {
            const run = await stream(prompt, pair, mode, {
                onToken: (corner, text) => channel.send("token", { corner, text }),
                onCornerDone: (corner, metrics) => channel.send("corner", { corner, metrics }),
                onJudgeStart: () =>
                    channel.send("judge", {
                        model: mode === "openrouter" ? JUDGE_MODEL_ID : mode === "mock" ? "mock" : "groq",
                    }),
            })

            if (channel.isClosed) return

            const record = createBattleRecord({ prompt, pair, mode, run, source: "stream" })
            // Keep the id announced in the start event so the client can link it.
            record.battleId = battleId
            const persisted = await persist(store, record)

            await rememberBattle(cache, cacheKey, {
                ...run,
                battleId: record.battleId,
                persisted,
            })

            channel.send("done", {
                battleId: record.battleId,
                persisted,
                cached: false,
                result: run.result,
                metrics: run.metrics,
            })
        } catch (error: unknown) {
            const payload = errorPayload(error)
            console.error("Arena stream error:", error)
            channel.send("error", payload.body)
        } finally {
            channel.close()
        }
    })

    app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
        const details = error as { type?: string; status?: number; message?: string }

        if (details?.type === "entity.too.large") {
            return response.status(400).json({
                error: "Request body is too large. Prompts are capped at 2,000 characters.",
                code: "PAYLOAD_TOO_LARGE",
            })
        }

        if (details?.type === "entity.parse.failed") {
            return response.status(400).json({
                error: "Request body must be valid JSON.",
                code: "INVALID_JSON",
            })
        }

        console.error("Unhandled arena error:", error)

        response.status(details?.status ?? 500).json({
            error: "Something went wrong in the arena",
        })
    })

    return app
}
