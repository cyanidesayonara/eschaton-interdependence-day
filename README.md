# ESCHATON: Interdependence Day

A stylized, playable 3D multiplayer web game inspired by the infamous four-court nuclear deterrence meltdown on 8 November (Interdependence Day) in David Foster Wallace's *Infinite Jest*—built with **TypeScript**, **Three.js**, and **Cloudflare PartyServer**, with 100% IP decoupling via `theme.json`.

> Unofficial non-commercial fan tribute. Append `?theme=original` in the browser (or build with `VITE_THEME=original`) to switch instantly into the built-in commercial-safe original IP reskin (*Courtside Deterrence: Varsity Fallout*) with zero code changes.

## What's Ready Out of the Box

- **Playable 3D Cel-Shaded 4-Court Vertical Slice (`apps/client/src/scene/`)**: Stepped 3-band toon shading, inverted-hull cartoon ink outlines, dynamic 2048×1536 canvas court surface collecting melting snow puddles & blast scorch rings, animated fence windsock, Otis P. Lord's glowing CRT cart + spinning propeller beanie (and White Beanie swap), stylized clothing targets, and falling wind-driven snow.
- **Expressive Cartoon Avatars & Dynamic Camera Director (`CharacterRig.ts`, `CameraDirector.ts`)**: All 6 faction leaders + Otis P. Lord with procedural 256×256 canvas faces (`SMUG`, `ANXIOUS`, `INDIGNANT`, `UNHINGED`), lip-flap speech animation, and smooth overview / ball-tracker / reaction close-up / courtroom scrum / Meltdown camera cuts.
- **Zero-Asset Procedural Web Audio (`SynthAudio.ts`)**: Tennis thwacks, slush vs. dry bounces, 5-MT blasts, body-shot impacts, CRT beeps, live wind-modulated ambience, character synth voice blips, glass crack on Meltdown, and Coach deLint's pea-whistle.
- **Full Offline Solo & Daily Seeded Skirmish (`LocalRoom.ts`) + Online PartyServer (`apps/server`)**: Play immediately offline against 5 personality bots, compete on the Daily Seeded Skirmish with post-match **Footnote Awards** and a Wordle-style **EndStat Share Card**, or host/join 4-letter online rooms across itch.io and GitHub Pages.
- **Pemulis 4-Step Interactive Onboarding, Rules Dispute Courtroom Scrum, & E.T.A. Dorm Bulletin Board (`apps/client/src/ui/`)**.

## Quick Start (Initialize Git & Push to GitHub)

```bash
cd eschaton-interdependence-day
git init -b main
git add .
git commit -m "feat: playable 3D vertical slice for Eschaton Interdependence Day"
git remote add origin https://github.com/<YOUR_USERNAME>/eschaton-interdependence-day.git
git push -u origin main
```

## Install, Test & Run Locally

```bash
pnpm install
pnpm test              # Runs ballistics, rules, awards, and canon.json / original.json schema tests
pnpm dev:client        # Boots playable 3D game on http://localhost:5173 (try ?theme=original too!)
pnpm dev:server        # Optional: starts Cloudflare PartyServer Durable Objects locally for Online Rooms
```

## Continuing in Antigravity or Claude

Open this folder in your IDE and start right away with polish & live playtesting:

> Run `pnpm install && pnpm test && pnpm typecheck` to verify everything compiles cleanly, then launch `pnpm dev:client`. Let's playtest a full Solo & Daily match, tune the lobbing feel and camera angles, wire up any remaining UI polish (e.g., private diplomacy trade offers, Troeltsch play-by-play ticker, and 3D hover target tooltips), and test 2-tab PartyServer online rooms via `pnpm dev:server`.
