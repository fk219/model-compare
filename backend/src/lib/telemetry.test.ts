import assert from "node:assert/strict"
import test from "node:test"
import { estimateTokens, extractUsage } from "./telemetry.js"

test("provider usage metadata wins over the character estimate", () => {
    const usage = extractUsage(
        {
            usage_metadata: {
                input_tokens: 120,
                output_tokens: 80,
                total_tokens: 200,
            },
            response_metadata: {},
        },
        "a prompt",
        "an answer",
    )

    assert.deepEqual(usage, {
        inputTokens: 120,
        outputTokens: 80,
        totalTokens: 200,
        tokensEstimated: false,
        costUsd: null,
    })
})

test("OpenRouter cost is captured when the provider reports it", () => {
    const usage = extractUsage(
        {
            usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
            response_metadata: { usage: { cost: 0.00042 } },
        },
        "prompt",
        "answer",
    )

    assert.equal(usage.costUsd, 0.00042)
})

test("missing usage falls back to a marked character estimate", () => {
    const prompt = "x".repeat(40)
    const answer = "y".repeat(80)
    const usage = extractUsage(null, prompt, answer)

    assert.equal(usage.inputTokens, estimateTokens(prompt))
    assert.equal(usage.outputTokens, estimateTokens(answer))
    assert.equal(usage.totalTokens, estimateTokens(prompt) + estimateTokens(answer))
    assert.equal(usage.tokensEstimated, true)
    assert.equal(usage.costUsd, null)
})

test("empty text estimates zero tokens", () => {
    assert.equal(estimateTokens(""), 0)
    assert.equal(estimateTokens("abc"), 1)
})
