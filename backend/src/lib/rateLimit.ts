import type { Request } from "express"
import { rateLimit, type RateLimitInfo, type Store } from "express-rate-limit"

export const INVOKE_LIMITS = {
    minute: { windowMs: 60 * 1000, limit: 6 },
    hour: { windowMs: 60 * 60 * 1000, limit: 40 },
} as const

const retryAfterSeconds = (request: Request, windowMs: number) => {
    const info = (request as Request & { rateLimit?: RateLimitInfo }).rateLimit
    const resetAt = info?.resetTime?.getTime() ?? Date.now() + windowMs

    return Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
}

/**
 * One limiter per window. Both are mounted on /api/invoke, so a client can
 * burst up to 6 in a minute and use at most 40 across an hour. A shared store
 * makes both windows hold across API instances; without one, the limiter uses
 * the library's process-local MemoryStore.
 */
export const createInvokeLimiter = (windowMs: number, limit: number, store?: Store) =>
    rateLimit({
        windowMs,
        limit,
        store,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        // Two windows are intentionally chained on the same routes: a 6/minute
        // limiter and a 40/hour limiter. The library's single-count heuristic
        // sees both increments and flags them; that is expected here.
        validate: { singleCount: false },
        handler: (request, response) => {
            const retryAfter = retryAfterSeconds(request, windowMs)

            response.setHeader("Retry-After", String(retryAfter))
            response.status(429).json({
                error: `Arena is at capacity. Try again in ${retryAfter}s.`,
                retryAfter,
            })
        },
    })
