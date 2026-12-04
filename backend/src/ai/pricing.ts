import config from "../config/config.js"

type PricingRow = {
    prompt: number
    completion: number
}

type PricingCache = {
    fetchedAt: number
    rows: Map<string, PricingRow>
}

export type OpenRouterModelRow = {
    id?: unknown
    pricing?: {
        prompt?: unknown
        completion?: unknown
    }
}

const PRICING_TTL_MS = 60 * 60 * 1000
const FALLBACK_PRICING_IDS: Record<string, string> = {
    cohere: "cohere/command-r7b-12-2024",
    groq: "openai/gpt-oss-120b",
}

let cache: PricingCache | null = null
let inFlight: Promise<PricingCache | null> | null = null

const positive = (value: unknown) => {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : null
}

/**
 * OpenRouter publishes per-token prices on its public model list. The endpoint
 * does not require an API key, so cost estimation works in fallback mode too.
 */
export const buildPricingMap = (rows: OpenRouterModelRow[]): Map<string, PricingRow> => {
    const map = new Map<string, PricingRow>()

    for (const row of rows) {
        if (typeof row.id !== "string" || !row.id.trim()) continue
        const prompt = positive(row.pricing?.prompt)
        const completion = positive(row.pricing?.completion)
        if (prompt === null || completion === null) continue
        map.set(row.id, { prompt, completion })
    }

    return map
}

export const estimateFromPricing = (
    rows: Map<string, PricingRow>,
    modelId: string,
    inputTokens: number | null,
    outputTokens: number | null,
): number | null => {
    if (inputTokens === null || outputTokens === null) return null
    const row = rows.get(modelId)
    if (!row) return null
    const cost = inputTokens * row.prompt + outputTokens * row.completion
    return Number.isFinite(cost) && cost >= 0 ? Number(cost.toFixed(8)) : null
}

const fetchPricing = async (): Promise<PricingCache | null> => {
    try {
        const response = await fetch(`${config.OPENROUTER_BASE_URL}/models`, {
            headers: {
                "HTTP-Referer": config.OPENROUTER_HTTP_REFERER,
                "X-Title": config.OPENROUTER_APP_TITLE,
            },
            signal: AbortSignal.timeout(8_000),
        })

        if (!response.ok) return null
        const body = (await response.json()) as { data?: OpenRouterModelRow[] }
        const rows = buildPricingMap(Array.isArray(body.data) ? body.data : [])
        if (rows.size === 0) return null
        return { fetchedAt: Date.now(), rows }
    } catch {
        return null
    }
}

export const refreshPricing = async (): Promise<void> => {
    if (inFlight) return inFlight.then(() => undefined)
    inFlight = fetchPricing()
    try {
        const next = await inFlight
        if (next) cache = next
    } finally {
        inFlight = null
    }
}

const getPricing = async (): Promise<Map<string, PricingRow> | null> => {
    if (cache && Date.now() - cache.fetchedAt < PRICING_TTL_MS) return cache.rows
    await refreshPricing()
    return cache?.rows ?? null
}

export const pricingIdFor = (modelId: string, mode: "openrouter" | "fallback" | "mock") => {
    if (mode === "fallback") return FALLBACK_PRICING_IDS[modelId] ?? modelId
    return modelId
}

export type CostableMetrics = {
    inputTokens: number | null
    outputTokens: number | null
    costUsd: number | null
}

/**
 * Provider usage is the source of truth. When a provider omits cost, estimate
 * it from its published per-token price and mark nothing else as a fake value.
 */
export const withEstimatedCost = async <T extends CostableMetrics>(
    metrics: T,
    modelId: string,
    mode: "openrouter" | "fallback" | "mock",
): Promise<T> => {
    if (mode === "mock" || metrics.costUsd !== null) return metrics
    if (metrics.inputTokens === null && metrics.outputTokens === null) return metrics

    const rows = await getPricing()
    if (!rows) return metrics
    const costUsd = estimateFromPricing(
        rows,
        pricingIdFor(modelId, mode),
        metrics.inputTokens,
        metrics.outputTokens,
    )
    return costUsd === null ? metrics : { ...metrics, costUsd }
}

export const startPricingRefresh = () => {
    void refreshPricing()
    const timer = setInterval(() => void refreshPricing(), PRICING_TTL_MS)
    timer.unref()
    return timer
}

export const resetPricingCacheForTests = () => {
    cache = null
    inFlight = null
}
