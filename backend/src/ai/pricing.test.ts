import assert from "node:assert/strict"
import { test } from "node:test"
import {
    buildPricingMap,
    estimateFromPricing,
    pricingIdFor,
} from "./pricing.js"

test("buildPricingMap keeps only rows with finite per-token prices", () => {
    const map = buildPricingMap([
        { id: "openai/gpt-4o-mini", pricing: { prompt: "0.00000015", completion: "0.0000006" } },
        { id: "broken/model", pricing: { prompt: "free", completion: "0.1" } },
        { id: "missing/pricing" },
    ])

    assert.deepEqual([...map.keys()], ["openai/gpt-4o-mini"])
    assert.deepEqual(map.get("openai/gpt-4o-mini"), {
        prompt: 0.00000015,
        completion: 0.0000006,
    })
})

test("estimateFromPricing multiplies input and output tokens by the row price", () => {
    const rows = buildPricingMap([
        { id: "test/model", pricing: { prompt: "0.000001", completion: "0.000002" } },
    ])

    assert.equal(estimateFromPricing(rows, "test/model", 1_000, 500), 0.002)
    assert.equal(estimateFromPricing(rows, "unknown/model", 1_000, 500), null)
    assert.equal(estimateFromPricing(rows, "test/model", null, 500), null)
})

test("fallback fighters map to their OpenRouter pricing ids", () => {
    assert.equal(pricingIdFor("cohere", "fallback"), "cohere/command-r7b-12-2024")
    assert.equal(pricingIdFor("groq", "fallback"), "openai/gpt-oss-120b")
    assert.equal(pricingIdFor("openai/gpt-4o-mini", "openrouter"), "openai/gpt-4o-mini")
})
