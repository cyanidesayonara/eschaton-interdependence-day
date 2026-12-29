# ESCHATON: Interdependence Day — Technical Architecture

## Core Pillars
1. **Deterministic Shared Core (`packages/shared`)**: Identical 120 Hz 3D ballistic physics (gravity, wind vector, Magnus spin, melting-snow bounce attenuation, net collisions, MIRV splits, body shots) and match rules run on both the Vite browser client and Cloudflare PartyServer Durable Objects.
2. **Complete IP Decoupling (`theme.json`)**: Every character name, faction label, dialogue bark, footnote, dispute card text, hazard announcement, and EndStat bulletin lives in `apps/client/public/themes/{canon,original}.json`, strictly validated at load time by `validateThemeConfig()`.
3. **Stylized 3D Cartoon Visuals & Dynamic Camera Director**: Stepped 3-band `MeshToonMaterial` shading, inverted-hull ink outlines, procedural 256×256 canvas facial expressions (`SMUG`, `ANXIOUS`, `INDIGNANT`, `UNHINGED`), and a priority-driven `CameraDirector` (`TACTICAL_OVERVIEW`, `SHOULDER_LOB`, `BALL_TRACKER`, `CHARACTER_REACTION`, `COURTROOM_SCRUM`, `MELTDOWN_CHAOS`).
4. **Zero-Friction Dual Hosting**: Vite builds with `base: './'` so one bundle deploys simultaneously to GitHub Pages and itch.io (`*.itch.zone`), both connecting to the same PartyServer Cloudflare Worker for seamless cross-platform multiplayer with 4-letter room codes and personality bot backfill.

## 400-Ball Canon Arsenal & Asymmetric Kits
| ID | Canon Code | Leader | Balls | Cap | Perk | Neurosis |
|---|---|---|---|---|---|---|
| `faction_01` | AMNAT | LaMont Chu | 80 | 16 | Bilateral Ceasefire | Performance Anxiety |
| `faction_02` | SOVWAR | Ann Kittenplan | 80 | 16 | Dead Hand Retaliation | Hair-Trigger Escalation |
| `faction_03` | REDCHI | Unnamed 13-Year-Olds | 65 | 13 | Quiet Second-Strike | Zero Diplomatic Clout |
| `faction_04` | INDPAK | J.J. Penn | 60 | 12 | Appeal to God | Map-Territory Blindness |
| `faction_05` | IRLIBSYR | Evan Ingersoll | 60 | 12 | Spoiler Utility | The Taboo Shot |
| `faction_06` | SOUTHAF | Josh Gopnik | 55 | 11 | Dorm Grudge | Bunker Mentality |

## Match Phases
`LOBBY` -> `BRIEFING` (15s) -> `DIPLOMACY` (45s) -> `LOB_INPUT` (30s) -> `SIMULATION_PLAYBACK` (12s) -> `DISPUTE` (15s, conditional) -> `AUDIT` (8s) -> loop (8 rounds) or `MELTDOWN` (20s real-time dodgeball) -> `POST_MATCH`.
