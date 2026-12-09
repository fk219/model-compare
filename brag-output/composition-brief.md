# Hyperframes Composition Brief: ModelCompare

## Objective
Create a short launch-style brag video for ModelCompare with voiceover and captions.

## Output
- Composition directory: `E:\FKodeLabs\Portfolio Projects\ModelCompare\brag-output\composition\`
- Rendered video: `E:\FKodeLabs\Portfolio Projects\ModelCompare\brag-output\brag.mp4`
- Format: landscape — 1920×1080
- Duration: ~17s (flex to VO; never past 25s)

## Source Material
- Project root: `E:\FKodeLabs\Portfolio Projects\ModelCompare`
- Primary files read: `README.md`, `docs/case-study.md`, `frontend/src/app/App.css`, `backend/src/app.ts`
- Product name: ModelCompare
- Tagline / strongest claim: "Pick two. A third judge keeps score." — "the winner is derived from those scores"
- Key UI or visual moment to recreate: the two-corner stream into the judge scorecard flip
- Copy that must appear verbatim:
  - "Pick two. A third judge keeps score."
  - "CORNER A" / "CORNER B" / "JUDGE"
  - "derived from the scores — never invented"

## Creative Direction
- Tone preset: app-store
- Creative direction: clean feature-card energy over a dark tech floor
- Interpretation: card-based reveals, tight spacing; the scores are the drama
- Angle: the judge is a separate, fixed role — derivation beats vibes
- Hook: "One prompt." → "Two corners."
- Outro / punchline: "ModelCompare. Pick two. A third judge keeps score."
- Avoid: generic SaaS language, abstract filler, invented claims

## Visual Identity
- Background: #0c0e12; panel #14171d; raised #191d25; hairline #262b34
- Text: #edeae3; muted #959aa3
- Accent: #5b8cff (A), #ff5147 (B), #d8a73c (judge)
- Display font: Outfit; Body: Inter; Data: Space Mono
- Visual references: split-duel layout, judges' scorecard, winner ribbon

## Storyboard
1. Hook — 3.2s — "One prompt." → split seams → "Two corners."
2. The stream — 3.8s — two corner cards, mono bars stream in
3. The judge — 4.5s — gold judge card; two scorecards flip 8.5 / 7.2
4. Derivation — 3.0s — "WINNER · CORNER A"; derivation sub-line
5. Outro — 2.7s — "ModelCompare." / "Pick two. A third judge keeps score."

## Audio
- Audio role: clean techy bed
- Audio arc: quiet → slight lift at scorecard → resolution → fade
- Music: `assets/music/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3`
- Music treatment: volume ~0.13, fade out last 1.5s
- Music cue guidance: detect via `npx hyperframes beats`; lock the scorecard flip and the winner banner
- Audio-reactive treatment: none
- Audio-coupled moments:
  - Scene 1 — two seam draws
  - Scene 2 — subtle ticks while bars stream
  - Scene 3 — tick per score flip
  - Scene 4 — banner landing
  - Scene 5 — low landing
- SFX selection guidance: soft, low; card and tick sounds
- SFX analysis guidance: brag skill `assets/sfx/sfx-analysis.md`
- Audio files: music → `composition/assets/music/`; VO → `composition/assets/voiceover.wav`

## Voiceover
- Enabled. `af_heart` via `npx hyperframes tts`; script in brag-plan.md

## Captions
- Five drops bottom-left synced to VO (text in brag-plan.md § Captions)

## Hyperframes Instructions
Load `hyperframes`, `hyperframes-registry`, `hyperframes-cli`, `media-use`.

Requirements:
- Real UI recreation: corner cards + judge scorecard
- Text readable; floors honored
- 15–25s; flex to VO
- Music/SFX layer; music ducks (constant low)
- Beat locks: scorecard flip + winner banner (±0.15s)
- No audio-reactive
- `hyperframes check` before render — fix every error including contrast
- Local only
