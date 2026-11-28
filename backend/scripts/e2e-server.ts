process.env.ARENA_MOCK = "1"
process.env.NODE_ENV = "test"
process.env.PORT = process.env.E2E_PORT || "3100"

const { createApp } = await import("../src/app.js")
const { MemoryBattleStore } = await import("../src/data/memoryStore.js")

const port = Number(process.env.PORT)
const store = new MemoryBattleStore()
const app = createApp({ store, enableRateLimit: false })

app.listen(port, () => {
    console.log(`Mock arena listening on http://localhost:${port}`)
})
