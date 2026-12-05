import { createApp } from "./src/app.js"
import { startPricingRefresh } from "./src/ai/pricing.js"
import { createBattleStore } from "./src/data/index.js"

const PORT = process.env.PORT || 3000

const { store, shared, fallbackReason } = await createBattleStore()

if (fallbackReason) {
    console.warn(`Battle store: memory (${fallbackReason})`)
} else {
    console.log(`Battle store: ${store.kind}`)
    console.log(`Shared cache and limits: ${shared.cache.kind}`)
}

startPricingRefresh()
const app = createApp({
    store,
    cache: shared.cache,
    rateLimitStores: shared.rateLimitStores,
})

const server = app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`)
})

const shutdown = async (signal: string) => {
    console.log(`${signal} received, closing the arena`)
    server.close()
    await shared.cache.close()
    await store.close()
    process.exit(0)
}

process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))
