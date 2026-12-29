# ESCHATON: Interdependence Day

A stylized, playable 3D multiplayer web game inspired by the infamous four-court nuclear deterrence meltdown on 8 November (Interdependence Day) in David Foster Wallace's *Infinite Jest*—built with **TypeScript**, **Three.js**, and **Cloudflare PartyServer**, with 100% IP decoupling via `theme.json`.

> Unofficial non-commercial fan tribute. Append `?theme=original` in the browser (or build with `VITE_THEME=original`) to switch instantly into the built-in commercial-safe original IP reskin (*Courtside Deterrence: Varsity Fallout*) with zero code changes.

## What's Ready Out of the Box

- **Playable 3D Cel-Shaded 4-Court Vertical Slice (`apps/client/src/scene/`)**: Stepped 3-band toon shading, inverted-hull cartoon ink outlines, dynamic 2048×1536 canvas court surface collecting melting snow puddles & blast scorch rings, animated fence windsock, Otis P. Lord's glowing CRT cart + spinning propeller beanie (and White Beanie swap), stylized clothing targets, and falling wind-driven snow.
- **A cast that reacts (`StageCast.ts`, `CharacterRig.ts`)**: the kids swing, cheer, sulk, stomp, run to the cart to argue and flee in Meltdown, with nine drawn expressions. Hal, Pemulis, Troeltsch and Axford watch from the pavilion.
- **Rules you can argue about**: the winner has the best damage-dealt to damage-taken ratio, disputes need real grounds from the last round, and each round ends with a recap of who hit whom.
- **Honest sourcing**: the in-game bulletin board lists what comes from the book and what was made up. See `ARCHITECTURE.md` for the parts still to check against the novel.
- **Zero-Asset Procedural Web Audio (`SynthAudio.ts`)**: Tennis thwacks, slush vs. dry bounces, 5-MT blasts, body-shot impacts, CRT beeps, live wind-modulated ambience, character synth voice blips, glass crack on Meltdown, and Coach deLint's pea-whistle.
- **Full Offline Solo & Daily Seeded Skirmish (`LocalRoom.ts`) + Online PartyServer (`apps/server`)**: Play immediately offline against 5 personality bots, compete on the Daily Seeded Skirmish with post-match **Footnote Awards** and a Wordle-style **EndStat Share Card**, or host/join 4-character online rooms across itch.io and GitHub Pages.
- **Pemulis 4-Step Interactive Onboarding, Rules Dispute Courtroom Scrum, & E.T.A. Dorm Bulletin Board (`apps/client/src/ui/`)**.

## Install, Test & Run Locally

```bash
pnpm install
pnpm test              # Runs ballistics, rules, awards, and canon.json / original.json schema tests
pnpm dev:client        # Boots playable 3D game on http://localhost:5173 (try ?theme=original too!)
pnpm dev:server        # Optional: starts Cloudflare PartyServer Durable Objects locally for Online Rooms
```
