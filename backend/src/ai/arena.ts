import type { AIMessage, AIMessageChunk } from "@langchain/core/messages"
import type { ArenaMode, BattleRun, CallMetrics, BattleResult } from "../arena/types.js"
import { isMockMode } from "../config/config.js"
import {
    CircuitBreakerRegistry,
    circuitRegistry,
    isRetryableError,
} from "../lib/resilience.js"
import { extractUsage } from "../lib/telemetry.js"
import { breakerKey, runCorner } from "./corners.js"
import { judgeAnswers } from "./judge.runner.js"
import { streamMockAnswer } from "./mock.js"
import type { ModelPair } from "./models.js"
import { createOpenRouterModel, getFallbackFighters, isOpenRouterEnabled } from "./models.ai.js"
import { withEstimatedCost } from "./pricing.js"

export const currentArenaMode = (): ArenaMode => {
    if (isMockMode()) return "mock"
    return isOpenRouterEnabled() ? "openrouter" : "fallback"
}

export type ArenaStreamHooks = {
    onToken?: (corner: "a" | "b", text: string) => void
    onCornerDone?: (corner: "a" | "b", metrics: CallMetrics) => void
    onJudgeStart?: () => void
}

const toResult = (
    pair: ModelPair,
    solutionA: string,
    solutionB: string,
    judged: Awaited<ReturnType<typeof judgeAnswers>>,
): BattleResult => ({
    model_1: pair.modelA.label,
    model_2: pair.modelB.label,
    solution_1: solutionA,
    solution_2: solutionB,
    judge: {
        solution_1_score: judged.result.solution_1_score,
        solution_2_score: judged.result.solution_2_score,
        solution_1_feedback: judged.result.solution_1_feedback,
        solution_2_feedback: judged.result.solution_2_feedback,
        winner: judged.result.winner,
    },
})

export const runArena = async (
    prompt: string,
    pair: ModelPair,
    mode: ArenaMode = currentArenaMode(),
    registry: CircuitBreakerRegistry = circuitRegistry,
): Promise<BattleRun> => {
    const started = performance.now()
    const [solutionA, solutionB] = await Promise.all([
        runCorner("a", pair.modelA, prompt, mode, registry),
        runCorner("b", pair.modelB, prompt, mode, registry),
    ])
    const judge = await judgeAnswers(
        {
            problem: prompt,
            solution_1: solutionA.text,
            solution_2: solutionB.text,
            model_1: pair.modelA.label,
            model_2: pair.modelB.label,
        },
        mode,
        registry,
    )

    return {
        result: toResult(pair, solutionA.text, solutionB.text, judge),
        metrics: {
            totalMs: Math.round(performance.now() - started),
            solutionA: solutionA.metrics,
            solutionB: solutionB.metrics,
            judge: judge.metrics,
        },
    }
}

type CornerStream = {
    text: string
    metrics: CallMetrics
}

const fallbackChatFor = (corner: "a" | "b") => {
    const { cohereModel, groqModel } = getFallbackFighters()
    return corner === "a" ? cohereModel : groqModel
}

const streamCorner = async (
    corner: "a" | "b",
    pair: ModelPair,
    prompt: string,
    mode: ArenaMode,
    hooks: ArenaStreamHooks,
    registry: CircuitBreakerRegistry,
): Promise<CornerStream> => {
    const model = corner === "a" ? pair.modelA : pair.modelB
    const started = performance.now()

    if (mode === "mock") {
        const text = await streamMockAnswer(model, prompt, corner, (chunk) =>
            hooks.onToken?.(corner, chunk),
        )
        const metrics: CallMetrics = {
            ...extractUsage(null, prompt, text),
            modelId: model.id,
            label: model.label,
            provider: model.provider,
            latencyMs: Math.round(performance.now() - started),
            attempts: 1,
        }
        hooks.onCornerDone?.(corner, metrics)
        return { text, metrics }
    }

    const chat = mode === "openrouter" ? createOpenRouterModel(model.id) : fallbackChatFor(corner)
    const breaker = registry.get(breakerKey(model))
    let delivered = false

    const attempt = async (): Promise<{ text: string; last: AIMessageChunk | null }> => {
        breaker.assertAvailable()
        let text = ""
        let last: AIMessageChunk | null = null

        try {
            const stream = await chat.stream(prompt)
            for await (const chunk of stream) {
                last = chunk as AIMessageChunk
                if (chunk.text) {
                    text += chunk.text
                    delivered = true
                    hooks.onToken?.(corner, chunk.text)
                }
            }
            breaker.recordSuccess()
            return { text, last }
        } catch (error) {
            breaker.recordFailure()
            throw error
        }
    }

    let result: { text: string; last: AIMessageChunk | null }
    try {
        result = await attempt()
    } catch (error) {
        // Only retry when no token reached the client; a mid-stream retry would
        // duplicate the partial answer in the live view.
        if (delivered || !isRetryableError(error)) throw error
        await new Promise<void>((resolve) => setTimeout(resolve, 400))
        result = await attempt()
    }

    const metrics: CallMetrics = {
        ...extractUsage(result.last as AIMessage | null, prompt, result.text),
        modelId: model.id,
        label: model.label,
        provider: model.provider,
        latencyMs: Math.round(performance.now() - started),
        attempts: 1,
    }
    const pricedMetrics = await withEstimatedCost(metrics, model.id, mode)
    hooks.onCornerDone?.(corner, pricedMetrics)

    return { text: result.text, metrics: pricedMetrics }
}

/**
 * Same battle, but both answers are consumed as token streams. The judge still
 * runs once, after both corners finish, so the scorecard is comparable to the
 * non-streaming path.
 */
export const streamArena = async (
    prompt: string,
    pair: ModelPair,
    mode: ArenaMode,
    hooks: ArenaStreamHooks = {},
    registry: CircuitBreakerRegistry = circuitRegistry,
): Promise<BattleRun> => {
    const started = performance.now()
    const [solutionA, solutionB] = await Promise.all([
        streamCorner("a", pair, prompt, mode, hooks, registry),
        streamCorner("b", pair, prompt, mode, hooks, registry),
    ])

    hooks.onJudgeStart?.()
    const judge = await judgeAnswers(
        {
            problem: prompt,
            solution_1: solutionA.text,
            solution_2: solutionB.text,
            model_1: pair.modelA.label,
            model_2: pair.modelB.label,
        },
        mode,
        registry,
    )

    return {
        result: toResult(pair, solutionA.text, solutionB.text, judge),
        metrics: {
            totalMs: Math.round(performance.now() - started),
            solutionA: solutionA.metrics,
            solutionB: solutionB.metrics,
            judge: judge.metrics,
        },
    }
}
