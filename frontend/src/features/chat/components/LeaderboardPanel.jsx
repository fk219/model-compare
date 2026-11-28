import { useEffect, useRef, useState } from "react"
import { fetchLeaderboard, fetchRecentBattles } from "../services/chat.api"

const CloseIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M3 3l10 10M13 3L3 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
)

const formatPercent = (value) => `${Math.round((Number(value) || 0) * 100)}%`

const formatDate = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Unknown"
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const winnerLabel = (battle, winner) => {
  if (winner === "solution_1") return battle.fighterA.label
  if (winner === "solution_2") return battle.fighterB.label
  return "Draw"
}

const LeaderboardPanel = ({ open, onClose }) => {
  const [board, setBoard] = useState(null)
  const [recent, setRecent] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const closeRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    let cancelled = false

    Promise.all([fetchLeaderboard(), fetchRecentBattles(6)])
      .then(([boardData, recentData]) => {
        if (cancelled) return
        setBoard(boardData)
        setRecent(recentData.battles || [])
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError?.message || "The global card is unavailable.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    const timer = window.setTimeout(() => closeRef.current?.focus(), 50)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined

    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose()
    }

    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="board-scrim" onClick={onClose}>
      <section
        className="board"
        role="dialog"
        aria-modal="true"
        aria-labelledby="board-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="leaderboard-panel"
      >
        <header className="board__head">
          <div>
            <p className="board__kicker">Every recorded bout</p>
            <h2 id="board-title" className="board__title">
              The global card
            </h2>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="board__close"
            onClick={onClose}
            aria-label="Close the global card"
          >
            <CloseIcon />
          </button>
        </header>

        {loading ? <p className="board__state">Loading the record…</p> : null}
        {error ? (
          <p className="board__state board__state--error" role="alert">
            {error}
          </p>
        ) : null}

        {board ? (
          <>
            <div className="board__totals">
              <span>
                <strong>{board.totals.battles}</strong> bouts
              </span>
              <span>
                <strong>{board.totals.models}</strong> models
              </span>
              <span>
                <strong>{board.totals.tokens.toLocaleString("en-US")}</strong> tokens
              </span>
              <span className={`board__store board__store--${board.store}`}>
                {board.store === "mongodb" ? "Persistent" : "In-memory demo"}
              </span>
            </div>

            {board.models.length === 0 ? (
              <p className="board__state">
                No battles recorded yet. Send the first prompt and the card fills in.
              </p>
            ) : (
              <div className="board__table-wrap">
                <table className="board__table">
                  <caption className="sr-only">Model standings from recorded battles</caption>
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Model</th>
                      <th scope="col">Record</th>
                      <th scope="col">Win rate</th>
                      <th scope="col">Avg score</th>
                      <th scope="col">Avg latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {board.models.map((row, index) => (
                      <tr key={row.modelId}>
                        <td className="board__rank">{String(index + 1).padStart(2, "0")}</td>
                        <td>
                          <span className="board__model">{row.label}</span>
                          <span className="board__provider">{row.provider}</span>
                        </td>
                        <td>
                          {row.wins}–{row.losses}–{row.ties}
                        </td>
                        <td>{formatPercent(row.winRate)}</td>
                        <td>{row.avgScore.toFixed(2)}</td>
                        <td>{row.avgLatencyMs.toLocaleString("en-US")} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="board__recent">
              <h3>Latest bouts</h3>
              {recent.length === 0 ? (
                <p className="board__state">Nothing on the card yet.</p>
              ) : (
                <ol>
                  {recent.map((battle) => (
                    <li key={battle.battleId}>
                      <span className="board__recent-teams">
                        {battle.fighterA.label} <small>vs</small> {battle.fighterB.label}
                      </span>
                      <span className="board__recent-result">
                        {winnerLabel(battle, battle.winner)}
                        <small> · {battle.scores.solution_1}–{battle.scores.solution_2}</small>
                      </span>
                      <time dateTime={battle.createdAt}>{formatDate(battle.createdAt)}</time>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <p className="board__note">
              Scores come from one fixed judge per mode, not a public benchmark. Prompts and
              answers are stored for the standings and removed after 180 days; the public card
              never shows prompt text.
            </p>
          </>
        ) : null}
      </section>
    </div>
  )
}

export { LeaderboardPanel }
