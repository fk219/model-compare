# ModelCompare: web client

React 19 + Vite front end for ModelCompare. See the [root README](../README.md) for the product overview, API contract, limits, privacy, and sharing behavior.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
npm run lint
npm run test:e2e # Playwright, starts a mock API and Vite
```

The client talks to the production API at `https://model-compare-api.onrender.com` unless `VITE_API_URL` is set. Both the JSON and streaming clients live in `src/features/chat/services/chat.api.js`. Fighter options come from `GET /api/models`, with a bundled fallback catalog if that request fails. The selected pair is saved in `localStorage` under `model-compare:model-pair:v1`. Shared report links are encoded entirely in the URL hash (`#b=...`), so static hosting needs no extra route.

The arena streams answers from `POST /api/battle/stream`, renders tokens in `LiveBout`, and falls back to `POST /api/invoke` if the stream fails. The **Global card** panel reads `/api/leaderboard` and `/api/battles`; it shows standings and recent bout metadata, never prompt text.

`/privacy` and `/terms` are handled by a small pathname guard in `src/app/App.jsx`. `vercel.json` rewrites unknown paths to `index.html`, so direct loads work in production. `public/robots.txt` and `public/sitemap.xml` point crawlers at the home, privacy, and terms URLs. Vercel Web Analytics is mounted once in the app root and needs no environment variables.

Playwright starts two servers from `playwright.config.js`: the API in mock mode on 3100 and Vite on 5172. The tests cover streamed tokens, the scorecard, the global card, and prompt privacy.
