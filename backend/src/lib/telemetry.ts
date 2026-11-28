type UsageMetadata = {
    input_tokens?: unknown
    output_tokens?: unknown
    total_tokens?: unknown
    cost?: unknown
}

type MessageLike = {
    usage_metadata?: UsageMetadata
    response_metadata?: Record<string, unknown>
}

export type ExtractedUsage = {
    inputTokens: number | null
    outputTokens: number | null
    totalTokens: number | null
    tokensEstimated: boolean
    costUsd: number | null
}

const toPositiveNumber = (value: unknown): number | null => {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null
}

const toCost = (value: unknown): number | null => {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : null
}

/** Rough fallback only; provider usage metadata wins whenever it exists. */
export const estimateTokens = (text: string): number =>
    text.length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4))

export const extractUsage = (
    message: MessageLike | null | undefined,
    prompt: string,
    outputText: string,
): ExtractedUsage => {
    const usage = message?.usage_metadata
    const responseMetadata = message?.response_metadata ?? {}
    const responseUsage = (responseMetadata.usage ?? {}) as Record<string, unknown>

    const inputTokens =
        toPositiveNumber(usage?.input_tokens) ??
        toPositiveNumber(responseUsage.prompt_tokens) ??
        toPositiveNumber(responseUsage.input_tokens)
    const outputTokens =
        toPositiveNumber(usage?.output_tokens) ??
        toPositiveNumber(responseUsage.completion_tokens) ??
        toPositiveNumber(responseUsage.output_tokens)
    const reportedTotal =
        toPositiveNumber(usage?.total_tokens) ?? toPositiveNumber(responseUsage.total_tokens)

    const hasProviderUsage = inputTokens !== null || outputTokens !== null || reportedTotal !== null

    const estimatedInput = estimateTokens(prompt)
    const estimatedOutput = estimateTokens(outputText)
    const totalTokens =
        reportedTotal ??
        ((inputTokens ?? 0) + (outputTokens ?? 0) > 0
            ? (inputTokens ?? 0) + (outputTokens ?? 0)
            : estimatedInput + estimatedOutput)

    const costUsd =
        toCost(usage?.cost) ??
        toCost(responseUsage.cost) ??
        toCost(responseMetadata.cost) ??
        toCost((responseUsage as { total_cost?: unknown }).total_cost)

    return {
        inputTokens: inputTokens ?? (hasProviderUsage ? null : estimatedInput),
        outputTokens: outputTokens ?? (hasProviderUsage ? null : estimatedOutput),
        totalTokens,
        tokensEstimated: !hasProviderUsage,
        costUsd,
    }
}
