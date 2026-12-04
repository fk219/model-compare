import type { AIMessage } from "@langchain/core/messages"
import { invokeResilient, type CircuitBreakerRegistry } from "../lib/resilience.js"
import { extractUsage } from "../lib/telemetry.js"
import type { CallMetrics } from "../arena/types.js"
import type { ArenaModel } from "./models.js"
import { createOpenRouterModel, getFallbackFighters } from "./models.ai.js"
import { withEstimatedCost } from "./pricing.js"
import { mockAnswer } from "./mock.js"

export type CornerRun = {
    text: string
    metrics: CallMetrics
}

const breakerKey = (model: ArenaModel) =>
    `${model.provider.toLowerCase()}:${model.id}`.slice(0, 120)

const fallbackModelFor = (corner: "a" | "b") => {
    const { cohereModel, groqModel } = getFallbackFighters()
    return corner === "a" ? cohereModel : groqModel
}

const toMetrics = (
    model: ArenaModel,
    prompt: string,
    text: string,
    message: AIMessage | null,
    latencyMs: number,
    attempts: number,
): CallMetrics => ({
    ...extractUsage(message, prompt, text),
    modelId: model.id,
    label: model.label,
    provider: model.provider,
    latencyMs: Math.round(latencyMs),
    attempts,
})

/**
 * One fighter call. The retry/breaker layer is keyed by provider and model, so
 * a flaky provider does not block a healthy one in the other corner.
 */
export const runCorner = async (
    corner: "a" | "b",
    model: ArenaModel,
    prompt: string,
    mode: "openrouter" | "fallback" | "mock",
    registry?: CircuitBreakerRegistry,
): Promise<CornerRun> => {
    if (mode === "mock") {
        const text = mockAnswer(model, prompt, corner)
        return {
            text,
            metrics: toMetrics(model, prompt, text, null, 20, 1),
        }
    }

    const chat = mode === "openrouter" ? createOpenRouterModel(model.id) : fallbackModelFor(corner)
    const started = performance.now()
    const { value, attempts } = await invokeResilient(
        breakerKey(model),
        async () => (await chat.invoke(prompt)) as AIMessage,
        { attempts: 3, baseDelayMs: 300, registry },
    )
    const latencyMs = performance.now() - started
    const text = value.text

    return {
        text,
        metrics: await withEstimatedCost(
            toMetrics(model, prompt, text, value, latencyMs, attempts),
            model.id,
            mode,
        ),
    }
}

export { breakerKey }
