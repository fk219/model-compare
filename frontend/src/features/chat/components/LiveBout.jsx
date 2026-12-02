const Equalizer = () => (
  <span className="eq" aria-hidden="true">
    {Array.from({ length: 7 }, (_, index) => (
      <i key={index} />
    ))}
  </span>
)

const Corner = ({ name, tone, text, done, judging, waking }) => {
  const state = text ? (done ? "Ready" : "Streaming") : waking ? "Waiting" : judging ? "Waiting" : "Drafting"

  return (
    <div className={`live-corner live-corner--${tone}`}>
      <div className="live-corner__head">
        <span className="live-corner__name">{name}</span>
        <span className="live-corner__state">{state}</span>
      </div>

      {text ? (
        <p className="live-corner__stream">
          {text}
          {done ? null : <span className="stream-caret" aria-hidden="true" />}
        </p>
      ) : (
        <Equalizer />
      )}
    </div>
  )
}

const LiveBout = ({ problem, modelA, modelB, live }) => {
  const judging = live?.phase === "judging"
  const waking = live?.phase === "waking"

  return (
    <section
      className="live-bout"
      role="status"
      aria-live="polite"
      aria-busy={judging ? "false" : "true"}
      data-testid="live-bout"
    >
      <div className="live-bout__top">
        <span className="on-air">
          <span className={`live-dot${waking ? " live-dot--waiting" : ""}`} aria-hidden="true" />
          {waking ? "Starting up" : "On air"}
        </span>
        <span className="live-bout__label">
          {waking
            ? "Waking the arena"
            : judging
              ? "Judges are scoring"
              : "Bout in progress"}
        </span>
      </div>

      <h2 className="live-bout__title">
        {waking
          ? "The arena is starting up"
          : judging
            ? "The judges are reading both answers"
            : "Models are battling"}
      </h2>

      {problem ? <p className="live-bout__prompt">“{problem}”</p> : null}

      <div className="live-bout__ring">
        <Corner
          name={modelA}
          tone="red"
          text={live?.a ?? ""}
          done={Boolean(live?.doneA)}
          judging={judging}
          waking={waking}
        />

        <span className="live-bout__vs" aria-hidden="true">
          VS
        </span>

        <Corner
          name={modelB}
          tone="blue"
          text={live?.b ?? ""}
          done={Boolean(live?.doneB)}
          judging={judging}
          waking={waking}
        />
      </div>

      <p className="live-bout__foot">
        {waking
          ? "The free tier sleeps when idle. Your prompt is queued and the bout starts as soon as the arena wakes."
          : judging
            ? "Both answers are in. A judge is scoring this bout."
            : "Answers stream in as each model writes. A judge scores them when both finish."}
      </p>
    </section>
  )
}

export { LiveBout }
