import { LegalShell } from "../components/LegalShell.jsx"

const PrivacyPage = () => (
  <LegalShell
    title="Privacy"
    kicker="What happens to your prompts"
    path="/privacy"
    summary="ModelCompare is a small beta demo, not an account-based product. This page explains what a prompt touches, what stays in your browser, and which services handle data."
  >
    <section className="legal-section" aria-labelledby="privacy-handling">
      <h2 id="privacy-handling">What you send and who handles it</h2>
      <p>
        Your prompt goes from the browser to the ModelCompare API on Render. The API sends it
        through OpenRouter to the two fighters you select, and each model writes one answer. A
        judge model also reads the prompt and both answers, then returns scores and written
        reasoning. The result comes back to your browser.
      </p>
      <p>
        If OpenRouter is not configured, the API falls back to Cohere for the red corner and Groq
        for the blue corner, with Groq running the judge.
      </p>
      <p>
        Model and hosting providers process data under their own terms and privacy policies. Only
        send prompts you are comfortable passing to these services.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-server">
      <h2 id="privacy-server">What is stored on the server</h2>
      <p>
        Finished battles are stored in a MongoDB Atlas database so the global card can show
        standings across visitors. There are no user accounts and no email addresses. A stored
        battle contains the prompt, both answers, the model labels, the judge scores and reasoning,
        latency and token counts, and a timestamp. It does not contain your IP address.
      </p>
      <p>
        The public card shows aggregate standings plus recent bout metadata: model labels, scores,
        winner, latency, and time. Prompt text and full answers are never returned by the public
        history endpoints. The stored prompt is used internally for the judge evaluation report.
      </p>
      <p>Two things live only in the API process memory while it runs:</p>
      <ul>
        <li>
          A response cache of up to 100 entries for 30 minutes, keyed by the trimmed prompt and
          the fighter pair, so a repeated prompt on the same pair can avoid another model call.
        </li>
        <li>
          Per-IP rate-limit counters for 6 requests per minute and 40 requests per hour.
        </li>
      </ul>
      <p>
        The cache and counters are process-local. They are cleared when the API restarts or
        redeploys and are not shared between instances. Battle records expire after 180 days
        through a MongoDB TTL index; Atlas may remove them on its next cleanup pass.
      </p>
      <p>
        Render, Vercel, and MongoDB Atlas may keep standard infrastructure logs, such as IP address,
        user agent, timestamp, and request path, under their own policies. ModelCompare does not use
        those logs to build user profiles.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-browser">
      <h2 id="privacy-browser">What is stored in your browser</h2>
      <p>
        Battle history is saved in localStorage under the key{" "}
        <code>model-compare:fight-card:v1</code>. It contains the prompt, model names, both
        answers, scores, judge feedback, winner, date, and the last active bout. The app reads it
        on load to restore the fight card.
      </p>
      <p>
        Your fighter selection is saved under <code>model-compare:model-pair:v1</code> so the
        next bout starts with the same pair.
      </p>
      <p>
        Shared reports are compressed into the URL after <code>#b=</code>. That data is not sent to
        the API, but it is part of the link and may be kept in browser history. Anyone with the link
        can read it.
      </p>
      <p>
        Browser storage stays until you clear site data. The app does not expire it and cannot
        remove it from your device for you.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-cookies">
      <h2 id="privacy-cookies">Cookies and analytics</h2>
      <p>The app does not set cookies of its own.</p>
      <p>
        It loads Vercel Web Analytics to count page views in aggregate. Vercel's analytics script is
        designed to work without cookies, and Vercel processes that data under its own privacy
        policy. The app adds no advertising trackers and no cross-site profiles.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-processors">
      <h2 id="privacy-processors">Third-party processors</h2>
      <ul>
        <li>Vercel: serves the web app and runs Web Analytics.</li>
        <li>Render: hosts the API.</li>
        <li>MongoDB Atlas: stores finished battle records for the global card and judge evaluation.</li>
        <li>OpenRouter: routes fighter and judge calls to the selected models.</li>
        <li>
          Model providers: OpenAI, Anthropic, Google, Meta, Mistral AI, and DeepSeek operate the
          selectable models.
        </li>
        <li>Cohere and Groq: run the fallback fighters and the fallback judge.</li>
        <li>Google Fonts: serves the Anton, DM Mono, and Public Sans font files.</li>
      </ul>
      <p>
        Prompts and answers reach OpenRouter and the selected model providers as described above.
        In fallback mode they reach Cohere and Groq. Vercel and Google Fonts receive normal web
        request data, not your prompt.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-retention">
      <h2 id="privacy-retention">Retention</h2>
      <ul>
        <li>localStorage: until you clear it in your browser.</li>
        <li>Stored battles: 180 days, then removed by a MongoDB TTL index.</li>
        <li>Response cache: up to 30 minutes.</li>
        <li>Rate-limit counters: until the API process restarts.</li>
        <li>Public card: only aggregate standings and bout metadata; no prompt text.</li>
        <li>Provider logs: kept by each provider under its own policy.</li>
      </ul>
    </section>

    <section className="legal-section" aria-labelledby="privacy-choices">
      <h2 id="privacy-choices">Your choices</h2>
      <ul>
        <li>Clear site data in your browser to remove battle history.</li>
        <li>Use a private window if you do not want battles kept after it closes.</li>
        <li>Avoid sending secrets, personal data, or confidential material.</li>
        <li>Treat a share link as public to anyone who receives it.</li>
      </ul>
      <p>
        You can use ModelCompare without creating an account. There is no account to delete. If you
        need a specific battle removed before the 180-day expiry, email the address below with the
        approximate time and prompt; there is no public lookup by prompt.
      </p>
    </section>

    <section className="legal-section" aria-labelledby="privacy-contact">
      <h2 id="privacy-contact">Contact</h2>
      <p>
        Questions about this page: <a href="mailto:furqank219@gmail.com">furqank219@gmail.com</a>.
      </p>
    </section>
  </LegalShell>
)

export { PrivacyPage }
