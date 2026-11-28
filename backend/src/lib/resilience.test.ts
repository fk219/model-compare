import assert from "node:assert/strict"
import test from "node:test"
import {
    CircuitBreaker,
    CircuitBreakerRegistry,
    CircuitOpenError,
    invokeResilient,
    isRetryableError,
    withRetry,
} from "./resilience.js"

test("withRetry retries transient failures and reports attempts", async () => {
    const sleeps: number[] = []
    let calls = 0

    const result = await withRetry(
        async () => {
            calls += 1
            if (calls < 3) {
                const error = new Error("busy") as Error & { status: number }
                error.status = 503
                throw error
            }
            return "ok"
        },
        {
            attempts: 3,
            baseDelayMs: 100,
            random: () => 0,
            sleep: async (ms) => {
                sleeps.push(ms)
            },
        },
    )

    assert.equal(result.value, "ok")
    assert.equal(result.attempts, 3)
    assert.deepEqual(sleeps, [100, 200])
})

test("withRetry does not retry a 400", async () => {
    let calls = 0

    await assert.rejects(
        withRetry(
            async () => {
                calls += 1
                const error = new Error("bad request") as Error & { status: number }
                error.status = 400
                throw error
            },
            { attempts: 3, sleep: async () => {} },
        ),
        /bad request/,
    )

    assert.equal(calls, 1)
})

test("retryable errors include rate limits, 5xx and network codes", () => {
    assert.equal(isRetryableError({ status: 429 }), true)
    assert.equal(isRetryableError({ response: { status: 502 } }), true)
    assert.equal(isRetryableError({ code: "ECONNRESET" }), true)
    assert.equal(isRetryableError({ status: 401 }), false)
    assert.equal(isRetryableError(new Error("plain")), false)
})

test("the circuit opens after consecutive failures and closes after a probe", async () => {
    let now = 1_000
    const breaker = new CircuitBreaker("test", {
        failureThreshold: 3,
        cooldownMs: 5_000,
        now: () => now,
    })

    for (let attempt = 0; attempt < 3; attempt += 1) {
        breaker.assertAvailable()
        breaker.recordFailure()
    }

    assert.equal(breaker.state, "open")
    assert.throws(() => breaker.assertAvailable(), CircuitOpenError)

    now += 5_000
    assert.equal(breaker.state, "half-open")
    breaker.assertAvailable()
    breaker.recordSuccess()
    assert.equal(breaker.state, "closed")
})

test("invokeResilient records failures and refuses calls while open", async () => {
    let now = 1_000
    const registry = new CircuitBreakerRegistry({
        failureThreshold: 2,
        cooldownMs: 10_000,
        now: () => now,
    })

    const failing = () =>
        invokeResilient(
            "provider:model",
            async () => {
                throw Object.assign(new Error("upstream"), { status: 500 })
            },
            { attempts: 1, registry },
        )

    await assert.rejects(failing())
    await assert.rejects(failing())
    assert.equal(registry.get("provider:model").state, "open")

    await assert.rejects(
        invokeResilient("provider:model", async () => "never", { attempts: 1, registry }),
        CircuitOpenError,
    )

    now += 10_000
    const recovered = await invokeResilient("provider:model", async () => "back", {
        attempts: 1,
        registry,
    })
    assert.equal(recovered.value, "back")
    assert.equal(registry.get("provider:model").state, "closed")
})
