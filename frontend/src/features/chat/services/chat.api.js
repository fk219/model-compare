import axios from "axios"

const rawBase = import.meta.env.VITE_API_URL || "https://model-compare-api.onrender.com"
export const API_BASE = rawBase.replace(/\/+$/, "")

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
})

const MODEL_TIMEOUT_MS = 15_000
const HEALTH_TIMEOUT_MS = 8_000
const BATTLE_TIMEOUT_MS = 90_000
const STREAM_START_TIMEOUT_MS = 90_000

const startBattle = async (problem, modelA, modelB, options = {}) => {
  const response = await api.post(
    "/api/invoke",
    { problem, modelA, modelB },
    {
      timeout: options.timeout ?? BATTLE_TIMEOUT_MS,
      signal: options.signal,
    },
  )

  return response.data
}

export const pingArena = async ({ signal, timeout = HEALTH_TIMEOUT_MS } = {}) => {
  const response = await api.get("/health", { timeout, signal })
  return response.data
}

export const fetchModels = async ({ signal, timeout = MODEL_TIMEOUT_MS } = {}) => {
  const response = await api.get("/api/models", { timeout, signal })
  return response.data
}

export const fetchLeaderboard = async () => {
  const response = await api.get("/api/leaderboard")
  return response.data
}

export const fetchRecentBattles = async (limit = 6) => {
  const response = await api.get("/api/battles", { params: { limit } })
  return response.data
}

const readError = async (response) => {
  const data = await response.json().catch(() => ({}))
  const error = new Error(data.error || "The battle stream failed.")
  error.code = data.code
  error.retryAfter = data.retryAfter
  return error
}

/**
 * POST-based SSE. Events are start, token, corner, judge, done, and error.
 * The promise resolves with the done payload, so callers get the same shape as
 * the non-streaming endpoint plus the live hooks.
 */
export const streamBattle = async (problem, modelA, modelB, handlers = {}, options = {}) => {
  const controller = new AbortController()
  const forwardAbort = () => controller.abort()
  options.signal?.addEventListener("abort", forwardAbort, { once: true })

  const startupTimer = setTimeout(() => controller.abort(), STREAM_START_TIMEOUT_MS)

  let response
  try {
    response = await fetch(`${API_BASE}/api/battle/stream`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ problem, modelA, modelB }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error(
        "The arena took too long to wake. Wait a few seconds and try again.",
      )
      timeoutError.code = "WAKE_TIMEOUT"
      throw timeoutError
    }
    throw error
  } finally {
    clearTimeout(startupTimer)
  }

  if (!response.ok) throw await readError(response)
  if (!response.body) throw new Error("Streaming is not supported by this browser.")

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let settled = false

  return new Promise((resolve, reject) => {
    const dispatch = (event, data) => {
      if (event === "start") {
        handlers.onStart?.(data)
      } else if (event === "token") {
        handlers.onToken?.(data)
      } else if (event === "corner") {
        handlers.onCorner?.(data)
      } else if (event === "judge") {
        handlers.onJudge?.(data)
      } else if (event === "done") {
        settled = true
        resolve(data)
      } else if (event === "error") {
        settled = true
        const error = new Error(data.error || "The battle stream failed.")
        error.code = data.code
        error.retryAfter = data.retryAfter
        reject(error)
      }
    }

    const drain = () => {
      const chunks = buffer.split(/\r?\n\r?\n/)
      buffer = chunks.pop() ?? ""

      for (const chunk of chunks) {
        let event = "message"
        const dataLines = []

        for (const line of chunk.split(/\r?\n/)) {
          if (line.startsWith(":")) continue
          if (line.startsWith("event:")) event = line.slice(6).trim()
          if (line.startsWith("data:")) dataLines.push(line.slice(5).trim())
        }

        if (dataLines.length === 0) continue

        try {
          dispatch(event, JSON.parse(dataLines.join("\n")))
        } catch {
          // Ignore a malformed frame; the server sends JSON for every event.
        }

        if (settled) return
      }
    }

    const pump = async () => {
      try {
        while (!settled) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          drain()
        }

        buffer += decoder.decode()
        drain()

        if (!settled) {
          settled = true
          reject(new Error("The stream ended before the judge returned a verdict."))
        }
      } catch (error) {
        if (!settled) {
          settled = true
          reject(error)
        }
      }
    }

    pump()
  })
}

export default startBattle
