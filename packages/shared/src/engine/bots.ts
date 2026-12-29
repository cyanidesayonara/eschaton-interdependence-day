// packages/shared/src/engine/bots.ts

import { FACTION_BASELINES } from "../data/courtLayout";
import { DISPUTE_MECHANICS } from "../data/disputes";
import type {
  ActiveDisputeState,
  MatchState,
  SeatRoleId,
} from "../types/state";
import { FACTION_IDS, type FactionId } from "../types/theme";
import {
  type LobCommand,
  PHYSICS,
  type Vec3,
  type WarheadType,
} from "./ballistics";
import { getInterestedRuling } from "./disputes";
import { WARHEAD_BALL_COST } from "./rules";

/** Running count of lobs bots have already committed against each faction this round. */
export type BotAttention = Partial<Record<FactionId, number>>;

export interface BotPersonality {
  readonly aggression: number; // 0..1
  readonly windSkill: number; // 0..1 (how well they compensate for wind)
  readonly chaosBias: number; // 0..1 (likelihood to vote Chaos on disputes)
  readonly bodyShotChance: number; // 0..1 (IRLIBSYR highest)
  readonly preferredWarheads: readonly WarheadType[];
}

export const BOT_PERSONALITIES: Record<FactionId, BotPersonality> = {
  faction_01: {
    // AMNAT — LaMont Chu (measured, diplomatic)
    aggression: 0.55,
    windSkill: 0.72,
    chaosBias: 0.15,
    bodyShotChance: 0.0,
    preferredWarheads: ["STANDARD_5MT", "AIRBURST_5MT"],
  },
  faction_02: {
    // SOVWAR — Ann Kittenplan (relentless, high volume)
    aggression: 0.88,
    windSkill: 0.75,
    chaosBias: 0.55,
    bodyShotChance: 0.06,
    preferredWarheads: ["STANDARD_5MT", "MIRV_SPREAD"],
  },
  faction_03: {
    // REDCHI — Unnamed 13-Year-Olds (cold, surgical precision)
    aggression: 0.52,
    windSkill: 0.8,
    chaosBias: 0.25,
    bodyShotChance: 0.02,
    preferredWarheads: ["STANDARD_5MT", "AIRBURST_5MT"],
  },
  faction_04: {
    // INDPAK — J.J. Penn (technical, argumentative)
    aggression: 0.6,
    windSkill: 0.8,
    chaosBias: 0.45,
    bodyShotChance: 0.02,
    preferredWarheads: ["STANDARD_5MT", "AIRBURST_5MT"],
  },
  faction_05: {
    // IRLIBSYR — Evan Ingersoll (spoiler & chaos agent)
    aggression: 0.82,
    windSkill: 0.78,
    chaosBias: 0.9,
    bodyShotChance: 0.22,
    preferredWarheads: ["AIRBURST_5MT", "MIRV_SPREAD", "STANDARD_5MT"],
  },
  faction_06: {
    // SOUTHAF — Josh Gopnik (patient grudge-holder)
    aggression: 0.7,
    windSkill: 0.9,
    chaosBias: 0.35,
    bodyShotChance: 0.03,
    preferredWarheads: ["STANDARD_5MT"],
  },
};

/**
 * Computes an approximate LobCommand from origin to a target point,
 * compensating for wind according to the bot's windSkill.
 */
function solveAimCommand(
  shooterFactionId: FactionId,
  origin: Vec3,
  aimPoint: Vec3,
  wind: Vec3,
  warhead: WarheadType,
  windSkill: number,
  rng: () => number,
): LobCommand {
  const estFlightTime = 1.65;
  const windCompX = -wind.x * estFlightTime * 0.28 * windSkill;
  const windCompZ = -wind.z * estFlightTime * 0.28 * windSkill;

  const jitter = (1 - windSkill) * 1.4;
  const tx = aimPoint.x + windCompX + (rng() - 0.5) * jitter;
  const tz = aimPoint.z + windCompZ + (rng() - 0.5) * jitter;

  const dx = tx - origin.x;
  const dz = tz - origin.z;
  const dist = Math.hypot(dx, dz);
  const azimuth = Math.atan2(dx, -dz);

  const elevation = warhead === "AIRBURST_5MT" ? 0.82 : 0.68;
  // Rough ballistic inversion: R ~ (v^2 * sin(2*el)) / g with drag compensation
  const neededSpeed = Math.sqrt(
    Math.max(36, (dist * 1.18 * PHYSICS.GRAVITY) / Math.sin(2 * elevation)),
  );
  const power = Math.max(
    0.15,
    Math.min(
      1.0,
      (neededSpeed - PHYSICS.MIN_SPEED) / (PHYSICS.MAX_SPEED - PHYSICS.MIN_SPEED),
    ),
  );

  return {
    shooterFactionId,
    origin,
    azimuth,
    elevation,
    power,
    topspin: (rng() - 0.5) * 0.35,
    sidespin: 0,
    warhead,
  };
}

/**
 * Decides whether a bot activates its faction perk during DIPLOMACY.
 */
export function chooseBotDiplomacyPerk(
  state: MatchState,
  factionId: FactionId,
  rng: () => number,
): { usePerk: boolean; targetId?: FactionId } {
  const f = state.factions[factionId];
  if (f.perkUsesRemaining <= 0) return { usePerk: false };

  // SOUTHAF locks a Dorm Grudge rival on Round 1
  if (factionId === "faction_06" && !f.rivalFactionId) {
    const candidates = FACTION_IDS.filter((id) => id !== "faction_06");
    const pick = candidates[Math.floor(rng() * candidates.length)] ?? "faction_02";
    return { usePerk: true, targetId: pick };
  }

  // AMNAT pops Bilateral Ceasefire with SOVWAR if under pressure
  if (
    factionId === "faction_01" &&
    (f.tilt >= 45 || f.damageTakenThisRound >= 60) &&
    !state.whiteBeanieActive
  ) {
    return { usePerk: true, targetId: "faction_02" };
  }

  return { usePerk: false };
}

/**
 * Generates a list of LobCommands for a bot faction during LOB_INPUT,
 * honoring Turn Launch Caps, Ceasefires, Rival grudges, and Ingersoll's Taboo Shot.
 */
export function chooseBotLobs(
  state: MatchState,
  factionId: FactionId,
  rng: () => number,
  attention: BotAttention = {},
): LobCommand[] {
  const f = state.factions[factionId];
  const personality = BOT_PERSONALITIES[factionId];
  const origin: Vec3 = {
    x: FACTION_BASELINES[factionId].x,
    y: 1.5,
    z: FACTION_BASELINES[factionId].z,
  };

  // SOUTHAF stays peaceful early unless Bunker Mentality triggered or Rival attacked
  if (factionId === "faction_06" && f.isNeutral && state.round <= 2 && rng() < 0.5) {
    return [];
  }

  // The chaos agent sometimes "forgets" about the ceasefire
  const breaksTruce = factionId === "faction_05" && rng() < 0.35;
  const enemyTargets = state.targets.filter(
    (t) =>
      t.intact &&
      t.ownerId !== factionId &&
      t.ownerId !== f.owesFavorTo &&
      (breaksTruce || t.ownerId !== f.ceasefireWith || !state.whiteBeanieActive),
  );
  if (enemyTargets.length === 0) return [];

  // How many balls to commit this turn (paced by round escalation, aggression & Launch Cap)
  const cap = Math.min(f.currentLaunchCap, f.ballsRemaining);
  const escalation = Math.min(
    1.0,
    0.42 + (state.round - 1) * 0.09 + state.globalTilt * 0.003,
  );
  const desiredBallSpend = Math.max(
    1,
    Math.min(
      cap,
      Math.round(cap * (0.24 + personality.aggression * 0.44) * escalation),
    ),
  );

  const commands: LobCommand[] = [];
  let spent = 0;

  // IRLIBSYR Taboo Body Shot check when global tilt is climbing
  if (
    factionId === "faction_05" &&
    state.round >= 4 &&
    rng() < personality.bodyShotChance + state.globalTilt * 0.002 &&
    spent + 1 <= desiredBallSpend
  ) {
    const targetAvatar =
      state.avatars.find((a) => a.factionId === "faction_02") ??
      state.avatars.find((a) => a.factionId !== factionId);
    if (targetAvatar) {
      const dx = targetAvatar.position.x - origin.x;
      const dz = targetAvatar.position.z - origin.z;
      commands.push({
        shooterFactionId: factionId,
        origin,
        azimuth: Math.atan2(dx, -dz),
        // Fast and flat: drop just enough to arrive at shoulder height
        elevation: 0.02 + Math.hypot(dx, dz) * 0.0085,
        power: 0.88,
        topspin: 0,
        sidespin: 0,
        warhead: "STANDARD_5MT",
      });
      spent += 1;
    }
  }

  // Queue standard/airburst/MIRV lobs at prioritized enemy targets
  let guard = 0;
  while (spent < desiredBallSpend && guard < 12) {
    guard += 1;
    const warhead =
      personality.preferredWarheads[
        Math.floor(rng() * personality.preferredWarheads.length)
      ] ?? "STANDARD_5MT";
    const cost = WARHEAD_BALL_COST[warhead];
    if (spent + cost > desiredBallSpend) {
      if (spent + 1 <= desiredBallSpend) {
        const chosenTarget = pickWeightedTarget(state, factionId, enemyTargets, rng, attention);
        commands.push(
          solveAimCommand(
            factionId,
            origin,
            chosenTarget.position,
            state.wind,
            "STANDARD_5MT",
            f.rivalFactionId === chosenTarget.ownerId ? 0.98 : personality.windSkill,
            rng,
          ),
        );
        spent += 1;
      }
      break;
    }

    const chosenTarget = pickWeightedTarget(state, factionId, enemyTargets, rng, attention);
    const windSkill =
      factionId === "faction_06" && f.rivalFactionId === chosenTarget.ownerId
        ? 0.98 // Dorm Grudge wind-compensated arc!
        : personality.windSkill;

    commands.push(
      solveAimCommand(
        factionId,
        origin,
        chosenTarget.position,
        state.wind,
        warhead,
        windSkill,
        rng,
      ),
    );
    spent += cost;
  }

  return commands;
}

type BotTarget = MatchState["targets"][number];

function pickWeightedTarget(
  state: MatchState,
  shooterId: FactionId,
  candidates: readonly BotTarget[],
  rng: () => number,
  attention: BotAttention,
): BotTarget {
  // Nobody gets dogpiled: once a faction has enough incoming, look elsewhere.
  const maxIncoming = 3 + state.round;
  const open = candidates.filter((t) => (attention[t.ownerId] ?? 0) < maxIncoming);
  const pool = open.length > 0 ? open : candidates;
  const chosen = pickPreferredTarget(state, shooterId, pool, rng);
  attention[chosen.ownerId] = (attention[chosen.ownerId] ?? 0) + 1;
  return chosen;
}

function pickPreferredTarget(
  state: MatchState,
  shooterId: FactionId,
  pool: readonly BotTarget[],
  rng: () => number,
): BotTarget {
  const shooter = state.factions[shooterId];
  const anyOf = (list: readonly BotTarget[]): BotTarget =>
    list[Math.floor(rng() * list.length)]!;
  const ownedBy = (fid: FactionId): BotTarget[] => pool.filter((t) => t.ownerId === fid);

  // SOUTHAF heavily prioritizes its Dorm Grudge rival
  if (shooterId === "faction_06" && shooter.rivalFactionId) {
    const rivals = ownedBy(shooter.rivalFactionId);
    if (rivals.length > 0 && rng() < 0.8) return anyOf(rivals);
  }

  // Superpowers prioritize each other
  if (shooterId === "faction_01" || shooterId === "faction_02") {
    const rivals = ownedBy(shooterId === "faction_01" ? "faction_02" : "faction_01");
    if (rivals.length > 0 && rng() < 0.55) return anyOf(rivals);
  }

  // REDCHI opportunistically targets factions that were just arguing
  if (shooterId === "faction_03") {
    const arguing = pool.filter((t) => state.factions[t.ownerId].inActiveDispute);
    if (arguing.length > 0 && rng() < 0.6) return anyOf(arguing);
  }

  // From mid-match on, everyone starts eyeing whoever is winning
  if (state.round >= 4 && rng() < 0.4) {
    const leader = [...FACTION_IDS]
      .filter((fid) => fid !== shooterId)
      .sort((a, b) => state.factions[b].strategicScore - state.factions[a].strategicScore)[0]!;
    const leaderTargets = ownedBy(leader);
    if (leaderTargets.length > 0) return anyOf(leaderTargets);
  }

  return anyOf(pool);
}

export function chooseBotDisputeVote(
  state: MatchState,
  factionId: FactionId,
  dispute: ActiveDisputeState,
  rng: () => number,
): "A" | "B" {
  const f = state.factions[factionId];
  const spec = DISPUTE_MECHANICS[dispute.id];

  // SOUTHAF Bunker Mentality always votes chaos
  if (factionId === "faction_06" && f.bunkerMentalityActive) {
    return spec.chaosRuling;
  }

  // Self-interest first, then favors owed, then temperament
  const own = getInterestedRuling(state, dispute, factionId);
  if (own) return own;
  if (f.owesFavorTo) {
    const owed = getInterestedRuling(state, dispute, f.owesFavorTo);
    if (owed) return owed;
  }

  const bias = BOT_PERSONALITIES[factionId].chaosBias;
  return rng() < bias ? spec.chaosRuling : spec.strictRuling;
}

export function computeBotMeltdownInput(
  state: MatchState,
  roleId: SeatRoleId,
  rng: () => number,
): { moveX: number; moveZ: number; throwAt?: [number, number, number] } {
  const m = state.meltdown;
  if (!m) return { moveX: 0, moveZ: 0 };
  const me = m.players[roleId];
  if (me.eliminated) return { moveX: 0, moveZ: 0 };

  // GAMESTAT Otis P. Lord sprints away from the central CRT cart!
  if (roleId === "GAMESTAT") {
    const dx = me.x >= 0 ? 1 : -1;
    const dz = me.z >= 0 ? 1 : -1;
    return { moveX: dx * 0.9, moveZ: dz * 0.9 };
  }

  // Dodge first: step across the path of the nearest ball about to arrive
  const threat = m.balls.find((b) => {
    if (b.ownerRoleId === roleId) return false;
    const rx = me.x - b.x;
    const rz = me.z - b.z;
    const speed = Math.hypot(b.vx, b.vz) || 1;
    const ahead = (rx * b.vx + rz * b.vz) / speed;
    const lateral = Math.abs(rx * b.vz - rz * b.vx) / speed;
    return ahead > 0 && ahead < 6 && lateral < 1.1;
  });
  if (threat && rng() < 0.45) {
    const speed = Math.hypot(threat.vx, threat.vz) || 1;
    const side =
      (me.x - threat.x) * threat.vz - (me.z - threat.z) * threat.vx >= 0 ? 1 : -1;
    return { moveX: (threat.vz / speed) * side, moveZ: (-threat.vx / speed) * side };
  }

  // Otherwise go for whoever is close and has been nearest
  const rivals = FACTION_IDS.map((fid) => m.players[fid]).filter(
    (p) => p.roleId !== roleId && !p.eliminated,
  );
  if (rivals.length === 0) return { moveX: 0, moveZ: 0 };
  const byDistance = [...rivals].sort(
    (a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z),
  );
  const target = (rng() < 0.7 ? byDistance[0] : byDistance[1]) ?? byDistance[0]!;
  const dx = target.x - me.x;
  const dz = target.z - me.z;
  const dist = Math.hypot(dx, dz) || 1;

  // Close to throwing range, then circle
  const approach = dist > 9 ? 0.8 : dist < 4.5 ? -0.5 : 0.1;
  const orbit = 0.7 * (roleId.charCodeAt(roleId.length - 1) % 2 === 0 ? 1 : -1);
  const moveX = (dx / dist) * approach + (-dz / dist) * orbit + (rng() - 0.5) * 0.5;
  const moveZ = (dz / dist) * approach + (dx / dist) * orbit + (rng() - 0.5) * 0.5;

  // Throws are aimed where the target is now, plus kid-with-cold-fingers error
  const wobble = dist * 0.09;
  return {
    moveX,
    moveZ,
    ...(dist < 16 && rng() < 0.14
      ? {
          throwAt: [
            target.x + (rng() - 0.5) * 2 * wobble,
            1.1,
            target.z + (rng() - 0.5) * 2 * wobble,
          ] as [number, number, number],
        }
      : {}),
  };
}
