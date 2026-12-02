import { useEffect, useRef, useState } from "react"
import startBattle, {
  fetchModels,
  pingArena,
  streamBattle,
} from "../services/chat.api"
import {
  describeBattleError,
  formatBoutNumber,
  getBattleModelLabels,
  getResultMessage,
  loadFightCard,
  saveFightCard,
} from "../lib/battles"
import { MAX_PROMPT_LENGTH } from "../lib/limits"
import {
  FALLBACK_FIGHTERS,
  getModelLabel,
  loadModelPair,
  normalizeModels,
  resolveModelPair,
  saveModelPair,
} from "../lib/models"
import { clearShareHash, readSharedReport } from "../lib/share"
import { BattleView } from "../components/BattleView.jsx"
import { Composer } from "../components/Composer.jsx"
import { EmptyState } from "../components/EmptyState.jsx"
import { FighterPicker } from "../components/FighterPicker.jsx"
import { FightCard } from "../components/FightCard.jsx"
import { LeaderboardPanel } from "../components/LeaderboardPanel.jsx"
import { LiveBout } from "../components/LiveBout.jsx"
import { SharedReportPage } from "./SharedReportPage.jsx"

const MenuIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
    <path
      d="M2 4.5h12M2 8h12M2 11.5h8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
)

const WAKING_NOTICE =
  "Waking the arena. The free tier sleeps when idle, so the first load can take up to a minute."

const OFFLINE_NOTICE =
  "The live arena is still waking. Demo fighters are loaded; retry before a live bout."

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const ArenaPage = () => {
  // ----- 1. STATE ------------------------------------------------
  // All state lives here at the top. Nothing is duplicated in children.
  const [savedCard] = useState(loadFightCard)
  const [chats, setChats] = useState(savedCard.chats)
  const [activeChatId, setActiveChatId] = useState(savedCard.activeChatId)
  const [inputValue, setInputValue] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [pendingProblem, setPendingProblem] = useState("")
  const [freshBattleId, setFreshBattleId] = useState(null)
  const [live, setLive] = useState(null)
  const [leaderboardOpen, setLeaderboardOpen] = useState(false)

  const [models, setModels] = useState(FALLBACK_FIGHTERS)
  const [modelMode, setModelMode] = useState("loading")
  const [modelLoad, setModelLoad] = useState("loading")
  const [modelNotice, setModelNotice] = useState(WAKING_NOTICE)
  const [modelAttempt, setModelAttempt] = useState(0)
  const [modelSelection, setModelSelection] = useState(() =>
    loadModelPair(FALLBACK_FIGHTERS),
  )
  const { modelA, modelB } = modelSelection

  const [railOpen, setRailOpen] = useState(false)
  const [isMobileRail, setIsMobileRail] = useState(
    () => window.matchMedia("(max-width: 900px)").matches,
  )

  const textareaRef = useRef(null)
  const scrollRef = useRef(null)
  const railToggleRef = useRef(null)
  const railCloseRef = useRef(null)

  const activeChat = chats.find((chat) => chat.id === activeChatId) ?? null
  const activeIndex = activeChat
    ? chats.findIndex((chat) => chat.id === activeChat.id)
    : -1

  const modelALabel = getModelLabel(models, modelA)
  const modelBLabel = getModelLabel(models, modelB)
  const sameModel = Boolean(modelA && modelB && modelA === modelB)
  const activeResult =
    !loading && activeChat ? getResultMessage(activeChat)?.result : null
  const headerLabels = activeResult
    ? getBattleModelLabels(activeResult)
    : { model1: modelALabel, model2: modelBLabel }

  // ----- 2. HANDLERS -----------------------------------------------

  const closeRail = () => {
    setRailOpen(false)
    if (isMobileRail) railToggleRef.current?.focus()
  }

  const selectChat = (id) => {
    clearShareHash()
    setActiveChatId(id)
    setFreshBattleId(null)
    setError(null)
    closeRail()
  }

  const startNewChat = () => {
    clearShareHash()
    setActiveChatId(null)
    setFreshBattleId(null)
    setError(null)
    closeRail()
  }

  const retryModels = () => {
    setModelAttempt((attempt) => attempt + 1)
  }

  const changeModelA = (id) => {
    setModelSelection((current) => ({ ...current, modelA: id }))
  }

  const changeModelB = (id) => {
    setModelSelection((current) => ({ ...current, modelB: id }))
  }

  const handleSend = async () => {
    const problem = inputValue.trim()
    if (!problem || loading || sameModel) return

    if (problem.length > MAX_PROMPT_LENGTH) {
      setError(`Prompts are capped at ${MAX_PROMPT_LENGTH.toLocaleString("en-US")} characters. Trim it down and try again.`)
      return
    }

    clearShareHash()
    setError(null)
    setPendingProblem(problem)
    setLive({ a: "", b: "", phase: modelLoad === "ready" ? "streaming" : "waking", doneA: false, doneB: false })

    try {
      setLoading(true)

      let data
      try {
        data = await streamBattle(problem, modelA, modelB, {
          onStart: () =>
            setLive((current) =>
              current ? { ...current, phase: "streaming" } : current,
            ),
          onToken: ({ corner, text }) =>
            setLive((current) =>
              current ? { ...current, [corner]: `${current[corner] ?? ""}${text}` } : current,
            ),
          onCorner: ({ corner }) =>
            setLive((current) =>
              current
                ? { ...current, [corner === "a" ? "doneA" : "doneB"]: true }
                : current,
            ),
          onJudge: () =>
            setLive((current) => (current ? { ...current, phase: "judging" } : current)),
        })
      } catch (streamError) {
        if (streamError?.code === "WAKE_TIMEOUT") throw streamError
        // A proxy can break SSE; the JSON route still returns a complete bout.
        console.warn("Streaming failed, retrying as a single response:", streamError)
        data = await startBattle(problem, modelA, modelB)
      }

      if (!data?.result) throw new Error("The arena returned no verdict.")

      const chatId = data.battleId || Date.now().toString()

      setChats((currentChats) => [
        ...currentChats,
        {
          id: chatId,
          battleId: data.battleId,
          title: problem,
          createdAt: new Date().toISOString(),
          server: {
            persisted: Boolean(data.persisted),
            cached: Boolean(data.cached),
            mode: data.mode,
          },
          messages: [
            { id: `${chatId}-question`, role: "user", content: problem },
            { id: `${chatId}-result`, result: data.result, metrics: data.metrics },
          ],
        },
      ])
      setActiveChatId(chatId)
      setFreshBattleId(chatId)
      setInputValue("")
      if (modelLoad !== "ready") setModelAttempt((attempt) => attempt + 1)
    } catch (requestError) {
      console.error("Battle request failed:", requestError)
      setError(describeBattleError(requestError))
    } finally {
      setLoading(false)
      setLive(null)
    }
  }

  const pickPrompt = (prompt) => {
    setInputValue(prompt)
    textareaRef.current?.focus()
  }

  // ----- 3. EFFECTS -------------------------------------------------

  useEffect(() => {
    saveFightCard(chats, activeChatId)
  }, [chats, activeChatId])

  useEffect(() => {
    saveModelPair(modelA, modelB)
  }, [modelA, modelB])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    const goOffline = (notice) => {
      if (cancelled) return
      setModels(FALLBACK_FIGHTERS)
      setModelMode("fallback")
      setModelLoad("offline")
      setModelNotice(notice)
    }

    const loadArena = async () => {
      setModelLoad("loading")
      setModelMode("loading")
      setModelNotice(WAKING_NOTICE)

      const deadline = Date.now() + 90_000
      let awake = false

      while (!cancelled && Date.now() < deadline) {
        try {
          await pingArena({ signal: controller.signal })
          awake = true
          break
        } catch (requestError) {
          if (controller.signal.aborted) return
          await sleep(3_000)
        }
      }

      if (cancelled) return
      if (!awake) {
        goOffline(OFFLINE_NOTICE)
        return
      }

      try {
        const data = await fetchModels({ signal: controller.signal })
        if (cancelled) return

        const catalog = normalizeModels(data?.models)
        if (catalog.length < 2) throw new Error("The arena returned no fighter catalog.")

        const defaults = resolveModelPair(data?.defaultPair, catalog)
        const fallbackMode = data?.mode === "fallback"

        setModels(catalog)
        setModelMode(fallbackMode ? "fallback" : "openrouter")
        setModelLoad("ready")
        setModelNotice(
          fallbackMode
            ? "The arena is awake and running its demo pair."
            : typeof data?.notice === "string"
              ? data.notice
              : "",
        )
        setModelSelection((current) => {
          const hasA = catalog.some((model) => model.id === current.modelA)
          const hasB = catalog.some((model) => model.id === current.modelB)

          return resolveModelPair(
            {
              modelA: hasA ? current.modelA : defaults.modelA,
              modelB: hasB ? current.modelB : defaults.modelB,
            },
            catalog,
          )
        })
      } catch (requestError) {
        if (cancelled) return
        console.warn("Could not load the fighter list:", requestError)
        goOffline(
          "The arena is awake but the fighter list did not load. Retry, or use the demo pair.",
        )
      }
    }

    loadArena()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [modelAttempt])

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)")

    const syncRailMode = (event) => {
      setIsMobileRail(event.matches)
      if (!event.matches) setRailOpen(false)
    }

    query.addEventListener("change", syncRailMode)
    return () => query.removeEventListener("change", syncRailMode)
  }, [])

  useEffect(() => {
    if (!railOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return
      setRailOpen(false)
      railToggleRef.current?.focus()
    }

    document.addEventListener("keydown", handleKeyDown)
    if (isMobileRail) railCloseRef.current?.focus()

    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [railOpen, isMobileRail])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "auto" })
  }, [activeChatId, loading])

  // ----- 4. RENDER ---------------------------------------------------

  return (
    <div className="arena">
      <FightCard
        chats={chats}
        activeChatId={activeChatId}
        onSelect={selectChat}
        onNew={startNewChat}
        onClose={closeRail}
        loading={loading}
        open={railOpen}
        isMobile={isMobileRail}
        closeButtonRef={railCloseRef}
      />

      {railOpen ? (
        <div className="rail-scrim" aria-hidden="true" onClick={closeRail} />
      ) : null}

      <main className="stage">
        <header className="marquee">
          <div className="marquee__lead">
            <button
              type="button"
              ref={railToggleRef}
              className="card-toggle"
              onClick={() => setRailOpen(true)}
              aria-label={`Open fight card, ${chats.length} ${chats.length === 1 ? "bout" : "bouts"}`}
              aria-expanded={railOpen}
              aria-controls="fight-card"
            >
              <MenuIcon />
              <span className="card-toggle__label">Fight card</span>
              <span className="card-toggle__count">
                {String(chats.length).padStart(2, "0")}
              </span>
            </button>

            <div className="marquee__masthead">
              <span className={`marquee__live${loading ? " is-live" : ""}`}>
                {loading ? (
                  <>
                    <span className="live-dot" aria-hidden="true" />
                    Battle in progress
                  </>
                ) : (
                  "Model vs model"
                )}
              </span>
              <h1 className="wordmark">
                Model <span className="wordmark__hollow">Arena</span>
              </h1>
            </div>
          </div>

          <div className="marquee__extras">
            <p className="matchup">
              <span className="matchup__dot matchup__dot--red" aria-hidden="true" />
              {headerLabels.model1}
              <span className="matchup__x" aria-hidden="true">
                ×
              </span>
              {headerLabels.model2}
              <span className="matchup__dot matchup__dot--blue" aria-hidden="true" />
            </p>
            <p className="marquee__kicker">Official judges' scorecard</p>
            <button
              type="button"
              className="global-card-btn"
              onClick={() => setLeaderboardOpen(true)}
              data-testid="leaderboard-open"
            >
              Global card
              <span aria-hidden="true">↗</span>
            </button>
          </div>
        </header>

        <div className="stage__scroll" ref={scrollRef}>
          <div className="stage__inner">
            {loading ? (
              <LiveBout
                problem={pendingProblem}
                modelA={modelALabel}
                modelB={modelBLabel}
                live={live}
              />
            ) : activeChat ? (
              <BattleView
                chat={activeChat}
                boutNumber={formatBoutNumber(activeIndex)}
                isFresh={activeChat.id === freshBattleId}
              />
            ) : (
              <EmptyState
                chatCount={chats.length}
                onPickPrompt={pickPrompt}
                models={models}
                modelA={modelA}
                modelB={modelB}
                onChangeModelA={changeModelA}
                onChangeModelB={changeModelB}
                modelALabel={modelALabel}
                modelBLabel={modelBLabel}
                modelMode={modelMode}
                modelNotice={modelNotice}
                onRetryModels={modelLoad === "offline" ? retryModels : null}
              />
            )}
          </div>
        </div>

        {activeChat || loading ? (
          <div className="prefight">
            <div className="prefight__inner">
              <FighterPicker
                compact
                models={models}
                modelA={modelA}
                modelB={modelB}
                onChangeA={changeModelA}
                onChangeB={changeModelB}
                disabled={loading}
                mode={modelMode}
                notice={modelNotice}
                onRetry={modelLoad === "offline" ? retryModels : null}
              />
            </div>
          </div>
        ) : null}

        <Composer
          value={inputValue}
          onChange={setInputValue}
          onSubmit={handleSend}
          loading={loading}
          error={error}
          onDismissError={() => setError(null)}
          inputRef={textareaRef}
          sameModel={sameModel}
        />
      </main>

      {leaderboardOpen ? (
        <LeaderboardPanel open onClose={() => setLeaderboardOpen(false)} />
      ) : null}
    </div>
  )
}

const ChatPage = () => {
  const [sharedReport, setSharedReport] = useState(readSharedReport)

  useEffect(() => {
    const handleHashChange = () => setSharedReport(readSharedReport())

    window.addEventListener("hashchange", handleHashChange)
    return () => window.removeEventListener("hashchange", handleHashChange)
  }, [])

  const exitSharedReport = () => {
    clearShareHash()
    setSharedReport({ status: "none" })
  }

  if (sharedReport.status !== "none") {
    return <SharedReportPage report={sharedReport} onExit={exitSharedReport} />
  }

  return <ArenaPage />
}

export { ChatPage }
