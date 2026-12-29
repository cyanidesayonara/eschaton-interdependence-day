// packages/shared/src/engine/meltdown.ts

import { COURT_BOUNDS, FACTION_BASELINES } from "../data/courtLayout";
import type { MatchState, MeltdownPlayerState, SeatRoleId } from "../types/state";
import { FACTION_IDS, type EndingId, type FactionId } from "../types/theme";
import { MAX_FACULTY_ALERT } from "./rules";

export const MELTDOWN = {
  HITS_TO_ELIMINATE: 3,
  MOVE_SPEED: 7.0,
  THROW_SPEED: 18.0,
  THROW_LIFT: 3.1,
  THROW_COOLDOWN_MS: 550,
  HIT_GRACE_MS: 700,
  HIT_RADIUS: 0.72,
  HIT_MAX_HEIGHT: 2.0,
  START_DISTANCE: 100,
  /** The faculty were already on their way in. */
  RAID_START_DISTANCE: 85,
} as const;

/** Meltdown points stack on top of what each faction earned in the strategy rounds. */
export const MELTDOWN_SCORE = {
  HIT_LANDED: 8,
  HIT_TAKEN: -6,
  LAST_KID_STANDING: 25,
} as const;

const ALL_ROLES: readonly SeatRoleId[] = [...FACTION_IDS, "GAMESTAT"];

export function initializeMeltdown(state: MatchState, nowMs: number, durationMs = 20000): void {
  const players = {} as Record<SeatRoleId, MeltdownPlayerState>;
  for (const roleId of ALL_ROLES) {
    const pos = roleId === "GAMESTAT" ? COURT_BOUNDS.GAMESTAT_CART_POS : FACTION_BASELINES[roleId];
    players[roleId] = {
      roleId,
      x: pos.x,
      z: pos.z,
      vx: 0,
      vz: 0,
      hitsTaken: 0,
      hitsLanded: 0,
      eliminated: false,
      cooldownUntil: 0,
      safeUntil: 0,
    };
  }

  state.meltdownPending = false;
  state.phase = "MELTDOWN";
  state.phaseEndsAt = nowMs + durationMs;
  state.meltdown = {
    startedAt: nowMs,
    endsAt: nowMs + durationMs,
    deLintDistance: startDistance(state),
    players,
    balls: [],
  };
}

function startDistance(state: MatchState): number {
  return state.facultyAlert >= MAX_FACULTY_ALERT
    ? MELTDOWN.RAID_START_DISTANCE
    : MELTDOWN.START_DISTANCE;
}

export function computeDeLintDistance(state: MatchState, nowMs: number): number {
  const m = state.meltdown;
  if (!m) return MELTDOWN.START_DISTANCE;
  const duration = Math.max(1, m.endsAt - m.startedAt);
  const elapsedFrac = Math.max(0, Math.min(1, (nowMs - m.startedAt) / duration));
  return Math.max(0, Math.round(startDistance(state) - elapsedFrac * 85));
}

export function applyMeltdownInput(
  state: MatchState,
  roleId: SeatRoleId,
  moveX: number,
  moveZ: number,
  throwAt: readonly [number, number, number] | undefined,
  nowMs: number,
): void {
  const m = state.meltdown;
  if (!m) return;
  const p = m.players[roleId];
  if (p.eliminated) return;

  const mx = Number.isFinite(moveX) ? moveX : 0;
  const mz = Number.isFinite(moveZ) ? moveZ : 0;
  const mag = Math.hypot(mx, mz);
  const scale = (mag > 1 ? 1 / mag : 1) * MELTDOWN.MOVE_SPEED;
  p.vx = mx * scale;
  p.vz = mz * scale;

  if (!throwAt || roleId === "GAMESTAT" || nowMs < p.cooldownUntil) return;
  p.cooldownUntil = nowMs + MELTDOWN.THROW_COOLDOWN_MS;
  const dx = throwAt[0] - p.x;
  const dz = throwAt[2] - p.z;
  const dist = Math.hypot(dx, dz) || 1;
  m.balls.push({
    id: `mb_${roleId}_${nowMs}`,
    ownerRoleId: roleId,
    x: p.x,
    y: 1.3,
    z: p.z,
    vx: (dx / dist) * MELTDOWN.THROW_SPEED,
    vy: MELTDOWN.THROW_LIFT,
    vz: (dz / dist) * MELTDOWN.THROW_SPEED,
  });
}

/** Closest distance from point P to segment AB on the ground plane. */
function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Advances the brawl one tick. Returns true once it is over. */
export function stepMeltdown(state: MatchState, nowMs: number, dt: number): boolean {
  const m = state.meltdown;
  if (!m) return true;

  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  for (const roleId of ALL_ROLES) {
    const p = m.players[roleId];
    if (p.eliminated) continue;
    p.x = clamp(p.x + p.vx * dt, COURT_BOUNDS.MIN_X + 1, COURT_BOUNDS.MAX_X - 1);
    p.z = clamp(p.z + p.vz * dt, COURT_BOUNDS.MIN_Z + 1, COURT_BOUNDS.MAX_Z - 1);
  }

  // Sweep each ball along its whole step; at 10 Hz a fast ball would otherwise
  // jump clean over a player between ticks.
  m.balls = m.balls.filter((b) => {
    const fromX = b.x;
    const fromZ = b.z;
    b.vy -= 9.81 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    let victim: MeltdownPlayerState | null = null;
    let best: number = MELTDOWN.HIT_RADIUS;
    for (const roleId of ALL_ROLES) {
      const p = m.players[roleId];
      if (roleId === b.ownerRoleId || p.eliminated || b.y > MELTDOWN.HIT_MAX_HEIGHT) continue;
      const d = distToSegment(p.x, p.z, fromX, fromZ, b.x, b.z);
      if (d <= best) {
        best = d;
        victim = p;
      }
    }
    if (victim) {
      if (nowMs >= victim.safeUntil) {
        victim.hitsTaken += 1;
        victim.safeUntil = nowMs + MELTDOWN.HIT_GRACE_MS;
        victim.eliminated = victim.hitsTaken >= MELTDOWN.HITS_TO_ELIMINATE;
        m.players[b.ownerRoleId].hitsLanded += 1;
      }
      return false;
    }
    return b.y > 0.05;
  });

  m.deLintDistance = computeDeLintDistance(state, nowMs);
  const standing = FACTION_IDS.filter((fid) => !m.players[fid].eliminated);
  return nowMs >= m.endsAt || standing.length <= 1 || m.deLintDistance <= 0;
}

export function getMeltdownPositions(
  state: MatchState,
): Record<SeatRoleId, [number, number, boolean, number]> {
  const out = {} as Record<SeatRoleId, [number, number, boolean, number]>;
  if (!state.meltdown) return out;
  for (const roleId of ALL_ROLES) {
    const p = state.meltdown.players[roleId];
    out[roleId] = [Number(p.x.toFixed(2)), Number(p.z.toFixed(2)), p.eliminated, p.hitsTaken];
  }
  return out;
}

/**
 * Final standings: the damage ratio, plus Meltdown dodgeball points if it came
 * to that. One formula for every ending, so the strategy rounds still count once
 * the balls start flying.
 */
export function computeFinalScores(state: MatchState): Record<FactionId, number> {
  const m = state.meltdown;
  const standing = m ? FACTION_IDS.filter((fid) => !m.players[fid].eliminated) : [];
  const out = {} as Record<FactionId, number>;
  for (const fid of FACTION_IDS) {
    let total = state.factions[fid].strategicScore;
    if (m) {
      const p = m.players[fid];
      total += p.hitsLanded * MELTDOWN_SCORE.HIT_LANDED + p.hitsTaken * MELTDOWN_SCORE.HIT_TAKEN;
      if (standing.length === 1 && standing[0] === fid) total += MELTDOWN_SCORE.LAST_KID_STANDING;
    }
    out[fid] = Math.max(0, total);
  }
  return out;
}

export function evaluateMatchEnding(state: MatchState): {
  endingId: EndingId;
  winnerFactionId: FactionId;
} {
  const finalScores = computeFinalScores(state);
  const winnerFactionId = [...FACTION_IDS].sort((a, b) => finalScores[b] - finalScores[a])[0]!;

  let endingId: EndingId;
  if (state.meltdown) {
    endingId = state.meltdown.deLintDistance <= 0 ? "faculty_shutdown" : "meltdown_survivor";
  } else {
    endingId = state.nuclearWinterRoundsLeft > 0 ? "nuclear_winter_gambit" : "strategic_victory";
  }

  state.finalScores = finalScores;
  state.endingId = endingId;
  state.winnerFactionId = winnerFactionId;
  return { endingId, winnerFactionId };
}
