// packages/shared/src/engine/recap.ts

import type { MatchState } from "../types/state";
import { FACTION_IDS, type FactionId } from "../types/theme";

export interface RecapExchange {
  readonly attacker: FactionId;
  readonly victim: FactionId;
  damage: number;
  hits: number;
  destroyed: number;
  bodyShots: number;
}

export interface RoundRecap {
  /** Who hit whom, heaviest first. */
  readonly exchanges: RecapExchange[];
  readonly lobsBy: Record<FactionId, { thrown: number; onTarget: number }>;
  readonly scoreDelta: Record<FactionId, number>;
  readonly tiltDelta: Record<FactionId, number>;
}

/** Summarizes the round just played, after any rulings have amended it. */
export function buildRoundRecap(
  state: Pick<MatchState, "lastRoundResults" | "factions" | "targets">,
): RoundRecap {
  const table = new Map<string, RecapExchange>();
  const row = (attacker: FactionId, victim: FactionId): RecapExchange => {
    const key = `${attacker}>${victim}`;
    let r = table.get(key);
    if (!r) {
      r = { attacker, victim, damage: 0, hits: 0, destroyed: 0, bodyShots: 0 };
      table.set(key, r);
    }
    return r;
  };

  const lobsBy = {} as RoundRecap["lobsBy"];
  const scoreDelta = {} as Record<FactionId, number>;
  const tiltDelta = {} as Record<FactionId, number>;
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    lobsBy[fid] = { thrown: 0, onTarget: 0 };
    scoreDelta[fid] = f.strategicScore - f.scoreAtRoundStart;
    tiltDelta[fid] = f.tilt - f.tiltAtRoundStart;
  }

  const lastHitOn = new Map<string, RecapExchange>();
  for (const entry of state.lastRoundResults) {
    const tally = lobsBy[entry.factionId];
    tally.thrown += 1;
    let landed = false;
    for (const a of entry.outcome.applied) {
      if (a.damage <= 0) continue;
      const r = row(entry.factionId, a.ownerId);
      r.damage += a.damage;
      r.hits += 1;
      lastHitOn.set(a.targetId, r);
      if (a.ownerId !== entry.factionId) landed = true;
    }
    if (entry.result.bodyShot) {
      row(entry.factionId, entry.result.bodyShot.victimFactionId).bodyShots += 1;
    }
    if (landed) tally.onTarget += 1;
  }
  for (const [targetId, r] of lastHitOn) {
    if (!state.targets.find((t) => t.id === targetId)?.intact) r.destroyed += 1;
  }

  return {
    exchanges: [...table.values()].sort(
      (a, b) => b.bodyShots - a.bodyShots || b.damage - a.damage,
    ),
    lobsBy,
    scoreDelta,
    tiltDelta,
  };
}
