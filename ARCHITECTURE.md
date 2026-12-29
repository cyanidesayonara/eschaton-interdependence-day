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

Todd Possalthwaite (AMNAT) and Tim Peterson (SOVWAR) also stand on court as companions. `launcher` in the theme says which of the two swings the racquet.

## Match Phases
`LOBBY` -> `BRIEFING` -> `DIPLOMACY` -> `LOB_INPUT` -> `SIMULATION_PLAYBACK` -> `DISPUTE` (if anyone has grounds) -> `AUDIT` (recap) -> loop (8 rounds), or `MELTDOWN` (20 s of dodgeball) -> `POST_MATCH`. Phase lengths live in `LocalRoom.ts` (solo, skippable) and `EschatonRoom.ts` (online).

## Match Rules
All in `packages/shared/src/engine`, used unchanged by `LocalRoom` and the Durable Object:

- **Score** (`rules.ts`) is the ratio of damage inflicted to damage suffered. Both sides get a constant of 220 so the first hit does not decide the match, and everyone starts at 100. Bonuses are added on top.
- **Tilt** rises with damage, destroyed targets and every dispute, and eases between rounds. At 100% the match goes to Meltdown.
- **Yield** starts at half strength and grows each round, so an early salvo cannot knock anyone out.
- **Foot faults**: at 92% power or more you step over the baseline. The lob still counts, but anyone it hurts can have it voided.
- **Disputes** (`disputes.ts`): a card can be filed only if a real lob from the last round gives grounds for it, and a ruling amends that lob's recorded damage. Each faction may file two per match.
- **Meltdown** (`meltdown.ts`): dodgeball hits add to the match score and do not replace it. The highest total wins, so every match has a winner.
- **Recap** (`recap.ts`) derives "who hit whom" from the round's results.

`fairness.test.ts` covers these rules.

## What Comes From the Book
The in-game bulletin board shows the same split, from `meta.fromTheSource` and `meta.houseRules` in the theme file. Keep it honest when adding things.

**Confirmed against published summaries and character guides:** dead tennis balls as 5-megaton warheads, lobbed with racquets; clothing as targets, with shoes as submarines; the damage ratio deciding the winner; Interdependence Day, the first snow and the snow argument; Lord, his cart, computer and mood beanies, and the monitor he ends up inside; Kittenplan, Peterson, Possalthwaite, Penn and Ingersoll; Ingersoll hitting Kittenplan in the head; Hal, Pemulis, Troeltsch and Axford watching without stepping in.

**Unconfirmed, check against the novel:** the exact meaning of INDDIR, SUFDDIR and MAMA; socks as missile sites and towels as infrastructure; four courts (one fan source says six); the white truce beanie and the colors of the others; the propeller; Kittenplan's buzz cut; Pemulis's yachting cap; Axford's red hair; Hal's cup, and Hal feeling his own face.

**Invented for the game:** eight rounds, caps, perks, neuroses, Tilt, voting, ball trading, dispute cards, airburst and MIRV lobs, spin and growing yields; the scored brawl; Coach deLint arriving; Lord's umbrella; the bulletins and all dialogue; who leads AMNAT, REDCHI and SOUTHAF; the looks of anyone the book does not describe.

## Scene
- `StageCast.ts` owns everyone with a face and turns match events into who runs, looks, argues and panics.
- `CharacterRig.ts` animates one kid from the theme's `appearance` data. `CharacterFace.ts` draws the face. `MeshKit.ts` bakes each body part into one mesh plus one ink outline to keep draw calls low.
- `Props.ts` holds the clothing, monitor, pavilion and trees.
- `CameraDirector.setInsets()` keeps the shot inside the area not covered by panels.
