export class CircuitOpenError extends Error {
    readonly key: string
    readonly retryAfterMs: number

    constructor(key: string, retryAfterMs: number) {
        super(`Circuit for ${key} is open; retry in ${Math.ceil(retryAfterMs / 1000)}s`)
        this.name = "CircuitOpenError"
        this.key = key
        this.retryAfterMs = retryAfterMs
    }
}

export type CircuitState = "closed" | "open" | "half-open"

type BreakerOptions = {
    failureThreshold?: number
    cooldownMs?: number
    now?: () => number
}

/**
 * A small per-provider breaker. Five consecutive failures open the circuit for
 * thirty seconds; one probe request is allowed afterwards, and success closes it.
 */
export class CircuitBreaker {
    readonly key: string
    readonly failureThreshold: number
    readonly cooldownMs: number
    private readonly now: () => number
    private failures = 0
    private openedAt: number | null = null
    private halfOpen = false

    constructor(key: string, options: BreakerOptions = {}) {
        this.key = key
        this.failureThreshold = options.failureThreshold ?? 5
        this.cooldownMs = options.cooldownMs ?? 30_000
        this.now = options.now ?? Date.now
    }

    get state(): CircuitState {
        if (this.openedAt === null) return "closed"
        if (this.halfOpen) return "half-open"
        return this.now() - this.openedAt >= this.cooldownMs ? "half-open" : "open"
    }

    get failureCount() {
        return this.failures
    }

    assertAvailable(): void {
        const state = this.state
        if (state === "open") {
            const openedAt = this.openedAt ?? this.now()
            throw new CircuitOpenError(this.key, Math.max(0, openedAt + this.cooldownMs - this.now()))
        }

        if (state === "half-open") this.halfOpen = true
    }

    recordSuccess(): void {
        this.failures = 0
        this.openedAt = null
        this.halfOpen = false
    }

    recordFailure(): void {
        this.failures += 1

        if (this.state === "half-open" || this.failures >= this.failureThreshold) {
            this.openedAt = this.now()
            this.halfOpen = false
        }
    }

    snapshot() {
        return {
            key: this.key,
            state: this.state,
            failures: this.failures,
            openedAt: this.openedAt === null ? null : new Date(this.openedAt).toISOString(),
        }
    }
}

export class CircuitBreakerRegistry {
    private readonly breakers = new Map<string, CircuitBreaker>()
    private readonly options: BreakerOptions

    constructor(options: BreakerOptions = {}) {
        this.options = options
    }

    get(key: string): CircuitBreaker {
        const existing = this.breakers.get(key)
        if (existing) return existing

        const breaker = new CircuitBreaker(key, this.options)
        this.breakers.set(key, breaker)
        return breaker
    }

    snapshot() {
        return [...this.breakers.values()].map((breaker) => breaker.snapshot())
    }
}

export const circuitRegistry = new CircuitBreakerRegistry()

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504])

const readStatus = (error: unknown): number | null => {
    if (!error || typeof error !== "object") return null
    const candidate = error as {
        status?: unknown
        statusCode?: unknown
        response?: { status?: unknown }
        code?: unknown
    }

    const raw = candidate.status ?? candidate.statusCode ?? candidate.response?.status
    const status = Number(raw)
    if (Number.isFinite(status) && status > 0) return status
    return null
}

export const isRetryableError = (error: unknown): boolean => {
    if (error instanceof CircuitOpenError) return false

    const status = readStatus(error)
    if (status !== null) return RETRYABLE_STATUS.has(status)

    if (error && typeof error === "object") {
        const code = String((error as { code?: unknown }).code ?? "")
        if (
            [
                "ECONNRESET",
                "ECONNREFUSED",
                "ETIMEDOUT",
                "EAI_AGAIN",
                "ENOTFOUND",
                "UND_ERR_CONNECT_TIMEOUT",
                "UND_ERR_HEADERS_TIMEOUT",
                "UND_ERR_SOCKET",
            ].includes(code)
        ) {
            return true
        }

        const name = String((error as { name?: unknown }).name ?? "")
        if (name === "AbortError" || name === "TimeoutError") return true
    }

    return false
}

export type RetryOptions = {
    attempts?: number
    baseDelayMs?: number
    maxDelayMs?: number
    sleep?: (ms: number) => Promise<void>
    random?: () => number
    shouldRetry?: (error: unknown) => boolean
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const withRetry = async <T>(
    work: (attempt: number) => Promise<T>,
    options: RetryOptions = {},
): Promise<{ value: T; attempts: number }> => {
    const attempts = Math.max(1, options.attempts ?? 3)
    const baseDelayMs = options.baseDelayMs ?? 250
    const maxDelayMs = options.maxDelayMs ?? 4_000
    const sleep = options.sleep ?? defaultSleep
    const random = options.random ?? Math.random
    const shouldRetry = options.shouldRetry ?? isRetryableError

    let lastError: unknown

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            const value = await work(attempt)
            return { value, attempts: attempt }
        } catch (error) {
            lastError = error
            if (attempt >= attempts || !shouldRetry(error)) throw error

            const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1))
            const jitter = Math.round(backoff * 0.2 * random())
            await sleep(backoff + jitter)
        }
    }

    throw lastError
}

export type ResilientResult<T> = {
    value: T
    attempts: number
}

/**
 * Runs one provider call through its breaker and the retry policy. The breaker
 * is shared across requests because it lives in the process-wide registry.
 */
export const invokeResilient = async <T>(
    key: string,
    work: () => Promise<T>,
    options: RetryOptions & { registry?: CircuitBreakerRegistry } = {},
): Promise<ResilientResult<T>> => {
    const registry = options.registry ?? circuitRegistry
    const breaker = registry.get(key)

    return withRetry(
        async () => {
            breaker.assertAvailable()
            try {
                const value = await work()
                breaker.recordSuccess()
                return value
            } catch (error) {
                breaker.recordFailure()
                throw error
            }
        },
        options,
    )
}
