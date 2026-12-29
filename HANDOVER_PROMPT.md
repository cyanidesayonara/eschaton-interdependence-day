# Handover Prompt — ESCHATON: Interdependence Day

You are taking over development of **ESCHATON: Interdependence Day**, a stylized 3D multiplayer browser game inspired by the 8 November (Interdependence Day) Eschaton chapter in David Foster Wallace's *Infinite Jest*.

## Project Goals & Guardrails
- **Core Vibe:** Stylized cel-shaded 3D cartoon graphics, expressive procedural character faces (`SMUG`, `ANXIOUS`, `INDIGNANT`, `UNHINGED`), snappy dynamic camera cuts (lob tracking, whip-pan character close-ups, courtroom scrums at Otis P. Lord's CRT cart), and a retro phosphor-green GAMESTAT HUD that physically cracks when Table Tilt hits 100% and triggers a 20-second Meltdown dodgeball brawl.
- **100% IP Decoupling (CRITICAL):** Never hardcode character names, faction names, dialogue barks, dispute text, or footnotes in TypeScript. Every piece of narrative text and palette data MUST come from `apps/client/public/themes/canon.json` (fan tribute) or `apps/client/public/themes/original.json` (commercial-safe original IP reskin, *Courtside Deterrence: Varsity Fallout*, testable via `?theme=original`). Both files are strictly validated by `validateThemeConfig()` in `packages/shared/src/types/theme.ts`.
- **Deterministic Shared Core:** All 120 Hz 3D ballistic physics (gravity, wind vector, Magnus spin, melting-snow bounce attenuation, flat-ball penalties, net barriers, MIRV splits, body shots) and match rules live in `packages/shared` with zero DOM/Three.js dependencies so the Vite client and Cloudflare PartyServer Durable Object compute bit-for-bit identical outcomes.
- **Dual Free Hosting:** Must deploy identically to both **GitHub Pages** and **itch.io** (`*.itch.zone`) with `base: './'` in `vite.config.ts` and NO `SharedArrayBuffer` requirement, both connecting to the same Cloudflare Worker PartyServer backend for cross-platform 4-letter room-code multiplayer.
- **Diegetic Funneling:** Keep the **E.T.A. Dorm Bulletin Board** (`¹⁴`) modal linking to the developer's itch.io catalog (`meta.promoLinks` in `theme.json`).

## What Is Already Scaffolded in This Repo
Read `ARCHITECTURE.md` and `README.md`, then inspect the existing files:
- **`packages/shared`**:
  - `src/types/theme.ts` + `theme.test.ts` — Strict `ThemeConfig` schema and zero-dependency runtime validator (verifies both `canon.json` and `original.json` and the 400-ball canon pool).
  - `src/types/state.ts`, `src/types/messages.ts` — Match state and typed WebSocket client/server message contracts.
  - `src/data/courtLayout.ts`, `src/data/disputes.ts` — 4-court (Courts 11–14) geometry, nets, faction baselines, clothing target blueprints, seeded Mulberry32 PRNG, and dispute/hazard/bulletin IDs.
  - `src/engine/ballistics.ts` + `ballistics.test.ts` — Deterministic 120 Hz 3D lob physics, wind drift, Magnus spin, snow/flat-ball bounce attenuation, MIRV apex splits, Karachi graze detection, and `previewTrajectory()`.
  - `src/engine/rules.ts` + `rules.test.ts` — 8-round state machine, Turn Launch Caps, all 6 faction perks & neuroses, all 8 Rules Disputes (including REDCHI's `-1` vote weight), Court Hazards, EndStat Bulletins, secret state sanitization, Meltdown init, and 4 endings.
  - `src/engine/bots.ts` — 6 personality-driven AI bots (inverse ballistic aiming with wind skill, perk triggers, dispute voting, IRLIBSYR body shots, Meltdown dodgeball).
  - `src/engine/awards.ts` + `awards.test.ts` — Post-match Footnote Awards and Wordle-style Daily EndStat share card (`DAILY-YYYY-MM-DD`).
- **`apps/server`**:
  - `src/index.ts`, `src/EschatonRoom.ts`, `wrangler.jsonc` — Cloudflare Workers + PartyServer Durable Object with WebSocket Hibernation, Durable Object alarm phase timers, 4-letter room lobbies, mid-match bot backfill + session reconnection, playable 7th-seat GAMESTAT console, 10 Hz Meltdown ticks, and `*.itch.zone` / `*.github.io` CORS guard.
- **`apps/client`**:
  - `public/themes/canon.json` & `original.json`, `src/theme/ThemeLoader.ts` — Theme loading with `?theme=original` override and non-repeating bark picker.
  - `src/net/MatchTransport.ts`, `LocalRoom.ts`, `RoomClient.ts` — Shared client transport powering both zero-backend Solo/Daily Skirmish and Online PartyServer rooms.
  - `src/scene/ToonMaterials.ts`, `CharacterRig.ts`, `CameraDirector.ts`, `CourtScene.ts` — Cel-shaded 4-court 3D scene, inverted-hull outlines, dynamic 2048×1536 canvas court texture (melting snow patches + blast scorch craters), animated windsock, CRT cart + spinning propeller/White Beanie, 6+1 cartoon character rigs with 256×256 procedural faces, snow particles, and flight playback.
  - `src/audio/SynthAudio.ts` — Zero-asset procedural Web Audio SFX (tennis thwacks, dry/snow bounces, blasts, body shots, CRT beeps, live wind ambience, voice blips, glass crack, Coach deLint whistle).
  - `src/ui/HudController.ts`, `src/ui/modals.ts`, `src/styles.css`, `src/main.ts` — CRT HUD, click-to-aim + arc/power/spin sliders, Pemulis 4-step interactive tutorial, Dispute Courtroom Scrum modal, Dorm Bulletin Board, Post-Match Footnote Awards + share card, and Meltdown screen-crack overlay.
- **`.github/workflows/deploy-client.yml`** — Automated test + dual GitHub Pages & itch.io (`butler`) deployment.

## Your Immediate Tasks (In Order)
1. **Verify Baseline:** Run `pnpm install`, `pnpm test`, and `pnpm typecheck`. Fix any strict TypeScript, package version, or Vite/Three.js build friction so all tests and builds pass cleanly.
2. **Launch & Playtest Vertical Slice:** Start `pnpm dev:client`, play through a full Solo match and Daily Seeded Skirmish (and verify `?theme=original` loads cleanly), and check browser console for zero runtime errors.
3. **Polish 3D Feel & Missing UI Hooks:**
   - Tune 3D click-to-aim accuracy, trajectory arc visibility, camera angles, and character lighting/proportions so the courts look crisp and comic-book stylized.
   - Add 3D raycast hover tooltips on clothing targets (showing target name, code like `SACPOP`/`SILO`, owner faction, and remaining HP).
   - Add a **Jim Troeltsch Pavilion Radio** play-by-play banner (`theme.sideline.commentator.playByPlay`) and **Pemulis** mid-match interjection popups on body shots/disputes.
   - Add a proper **Online Lobby Screen** (showing claimed vs. bot seats, Ready toggles, Room Code copy button, and Host Start button) instead of auto-starting after 450ms in `main.ts`.
   - Wire up the **Ball-Trading** diplomacy button in the HUD (`DIPLOMACY_ACTION` -> `TRADE_BALLS`) and show each faction's active ceasefire/rival status clearly.
4. **Verify Online Multiplayer:** Run `pnpm dev:server` alongside `pnpm dev:client` and test a 2-browser-tab online room (including 1 human faction + 1 human GAMESTAT + 5 AI bots) through Diplomacy, Lobbing, a Dispute vote, and Meltdown.
5. **Pre-Launch Prep:** Update `meta.promoLinks` in `canon.json` and `original.json` with the real itch.io URL, test `pnpm build`, and verify the production bundle runs cleanly under `pnpm --filter client preview`.

Start by inspecting the workspace and executing **Task 1** (`pnpm install && pnpm test && pnpm typecheck`), then report the exact results and any fixes needed before moving to Task 2.
