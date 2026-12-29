// packages/shared/src/engine/rules.ts

import {
  COURT_NETS,
  createInitialAvatars,
  createInitialTargets,
} from "../data/courtLayout";
import {
  ALL_BULLETIN_IDS,
  ALL_HAZARD_IDS,
} from "../data/disputes";
import type {
  AppliedTargetDamage,
  CharacterMood,
  FactionRuntimeState,
  LobOutcome,
  MatchState,
  PublicMatchState,
  SeatAssignment,
  SeatRoleId,
  VerifiedLobEntry,
} from "../types/state";
import {
  FACTION_IDS,
  type DisputeId,
  type FactionId,
  type ThemeConfig,
} from "../types/theme";
import {
  type BallisticEnvironment,
  type LobCommand,
  type LobModifiers,
  type WarheadType,
  simulateLob,
} from "./ballistics";
import { applyTargetDamage, findLobGrievances, pickAutomaticDisputes } from "./disputes";

export const WARHEAD_BALL_COST: Record<WarheadType, number> = {
  STANDARD_5MT: 1,
  AIRBURST_5MT: 2,
  MIRV_SPREAD: 3,
  GROUND_BURST_DUD: 1,
};

const DEFAULT_ARSENALS: Record<FactionId, { balls: number; cap: number }> = {
  faction_01: { balls: 80, cap: 16 }, // AMNAT
  faction_02: { balls: 80, cap: 16 }, // SOVWAR
  faction_03: { balls: 65, cap: 13 }, // REDCHI
  faction_04: { balls: 60, cap: 12 }, // INDPAK
  faction_05: { balls: 60, cap: 12 }, // IRLIBSYR
  faction_06: { balls: 55, cap: 11 }, // SOUTHAF
};

/** Smallest ball gift that earns a favor. */
export const FAVOR_MIN_BALLS = 3;

const DEFAULT_PERK_USES: Record<FactionId, number> = {
  faction_01: 1, // Bilateral Ceasefire
  faction_02: 99, // Dead Hand Retaliation (passive trigger)
  faction_03: 99, // Quiet Second-Strike (passive)
  faction_04: 2, // Appeal to God (2x per match)
  faction_05: 99, // Spoiler Utility / Rogue Airburst
  faction_06: 1, // Dorm Grudge rival lock
};

/** Damage scale per round: the Cold War warms up before it goes hot. */
export const ROUND_YIELD: readonly number[] = [0.5, 0.65, 0.8, 1, 1, 1.1, 1.25, 1.25];
export function getRoundYield(round: number): number {
  const idx = Math.max(0, Math.min(ROUND_YIELD.length - 1, round - 1));
  return ROUND_YIELD[idx] ?? 1;
}

export const MAX_FACULTY_ALERT = 3;
export const DISPUTE_FILINGS_PER_MATCH = 2;
/** Launching at or above this power means your toe crossed the chalk. */
export const FOOT_FAULT_POWER = 0.92;
const BOT_FOOT_FAULT_CHANCE = 0.035;
/** Wind speed (m/s) at which light targets start to roll off their chalk mark. */
export const WIND_DRIFT_SPEED = 5.5;

/** Damages below this barely move the ratio, so one early hit cannot decide a match. */
const RATIO_CUSHION = 220;

/**
 * As in the novel, standing is the ratio of damage inflicted to damage
 * sustained: 100 is break-even. The cushion and bonuses are ours.
 */
export function computeStrategicScore(
  f: Pick<FactionRuntimeState, "damageDealtTotal" | "damageSustainedTotal" | "scoreBonus">,
): number {
  const ratio = (f.damageDealtTotal + RATIO_CUSHION) / (f.damageSustainedTotal + RATIO_CUSHION);
  return Math.max(0, Math.round(100 * ratio + f.scoreBonus));
}

/** Raises the faculty alert. Returns true when the faculty finally storm the courts. */
export function raiseFacultyAlert(state: MatchState, amount = 1): boolean {
  state.facultyAlert = Math.min(MAX_FACULTY_ALERT, state.facultyAlert + amount);
  return state.facultyAlert >= MAX_FACULTY_ALERT;
}

export function clampTilt(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function deriveMood(tilt: number, damaged: boolean): CharacterMood {
  if (tilt >= 80) return "UNHINGED";
  if (tilt >= 55) return "INDIGNANT";
  if (damaged || tilt >= 30) return "ANXIOUS";
  return "SMUG";
}

export function createInitialMatchState(
  roomCode: string,
  seed: string,
  theme?: ThemeConfig,
): MatchState {
  const seats = {} as Record<SeatRoleId, SeatAssignment>;
  const factions = {} as Record<FactionId, FactionRuntimeState>;

  for (const fid of FACTION_IDS) {
    const arsenal = theme
      ? {
          balls: theme.factions[fid].startingBalls,
          cap: theme.factions[fid].turnLaunchCap,
        }
      : DEFAULT_ARSENALS[fid];

    seats[fid] = {
      roleId: fid,
      isBot: true,
      playerId: null,
      sessionId: null,
      displayName: theme ? theme.factions[fid].leaderName : fid,
      connected: false,
      ready: false,
    };

    factions[fid] = {
      factionId: fid,
      ballsRemaining: arsenal.balls,
      baseLaunchCap: arsenal.cap,
      currentLaunchCap: arsenal.cap,
      ballsQueuedThisRound: 0,
      ballsLaunchedThisRound: 0,
      tilt: 0,
      mood: "SMUG",
      strategicScore: 100,
      perkUsesRemaining: DEFAULT_PERK_USES[fid],
      perkActiveThisRound: false,
      isNeutral: fid === "faction_06",
      bunkerMentalityActive: false,
      rivalFactionId: null,
      ceasefireWith: null,
      ceasefireRoundsLeft: 0,
      absorbedHeavyDamageLastRound: false,
      reticleJitterActive: false,
      inActiveDispute: false,
      damageTakenThisRound: 0,
      wasAttackedThisRound: false,
      disputeFilingsLeft: DISPUTE_FILINGS_PER_MATCH,
      owesFavorTo: null,
      damageDealtTotal: 0,
      damageSustainedTotal: 0,
      scoreBonus: 0,
      scoreAtRoundStart: 100,
      tiltAtRoundStart: 0,
    };
  }

  seats.GAMESTAT = {
    roleId: "GAMESTAT",
    isBot: true,
    playerId: null,
    sessionId: null,
    displayName: theme ? theme.sideline.gamestat.name : "GAMESTAT",
    connected: false,
    ready: false,
  };

  return {
    roomCode,
    seed,
    hostSessionId: null,
    round: 0,
    maxRounds: 8,
    phase: "LOBBY",
    phaseEndsAt: 0,
    wind: { x: 2.0, y: 0, z: -1.0 },
    snowLevel: 10,
    globalTilt: 0,
    whiteBeanieActive: false,
    nuclearWinterRoundsLeft: 0,
    doubleYieldActive: false,
    activeHazardId: null,
    activeBulletinId: null,
    commsScrambledBetweenSuperpowers: false,
    spasexActive: false,
    seats,
    factions,
    targets: createInitialTargets(),
    avatars: createInitialAvatars(),
    snowPatches: [],
    queuedLobs: [],
    lastRoundResults: [],
    pendingDisputeQueue: [],
    activeDispute: null,
    disputeReturnPhase: "AUDIT",
    ruledDisputeKeys: [],
    facultyAlert: 0,
    meltdownPending: false,
    meltdown: null,
    chatLog: [],
    endingId: null,
    winnerFactionId: null,
    finalScores: null,
  };
}

/**
 * Advances round counters, rolls Nov. 8 weather, hazard, and CRT EndStat bulletin,
 * and applies per-round faction passives (Dead Hand Retaliation, Dorm Grudge salvage).
 */
export function startNewRound(
  state: MatchState,
  rng: () => number,
): void {
  state.round += 1;
  state.queuedLobs = [];
  state.lastRoundResults = [];
  state.pendingDisputeQueue = [];
  state.commsScrambledBetweenSuperpowers = false;

  // Advance snow & add melting snow patches as Interdependence Day worsens
  state.snowLevel = Math.min(100, state.snowLevel + 10 + Math.floor(rng() * 10));
  if (state.snowLevel >= 35 && state.snowPatches.length < 8) {
    state.snowPatches.push({
      center: {
        x: (rng() - 0.5) * 26,
        z: (rng() - 0.5) * 20,
      },
      radius: 1.8 + rng() * 1.6,
    });
  }

  // Everyone gets a breath between rounds
  if (state.round > 1) state.globalTilt = clampTilt(state.globalTilt - 4);

  // Roll Court Hazard & EndStat Bulletin
  const hazardIdx = Math.floor(rng() * ALL_HAZARD_IDS.length);
  const bulletinIdx = Math.floor(rng() * ALL_BULLETIN_IDS.length);
  state.activeHazardId = ALL_HAZARD_IDS[hazardIdx] ?? null;
  state.activeBulletinId = ALL_BULLETIN_IDS[bulletinIdx] ?? null;

  // Wind shifts gradually, so what a player learned last round still helps this
  // round. Only a Crosswind Squall may break the pattern.
  const prevMag = Math.hypot(state.wind.x, state.wind.z);
  let windMag: number;
  let windAngle: number;
  if (state.round === 1) {
    windMag = 1.5 + rng() * 3.0;
    windAngle = rng() * Math.PI * 2;
  } else {
    windMag = Math.max(1.2, Math.min(6.2, prevMag + (rng() - 0.45) * 2.4));
    windAngle = Math.atan2(state.wind.z, state.wind.x) + (rng() - 0.5) * 1.1;
  }
  if (state.activeHazardId === "hazard_crosswind_squall") {
    windMag = Math.max(7.5, windMag + 4.0);
  }
  state.wind = {
    x: Number((Math.cos(windAngle) * windMag).toFixed(2)),
    y: 0,
    z: Number((Math.sin(windAngle) * windMag).toFixed(2)),
  };

  // Decay ceasefires & lingering fallout, reset round trackers
  let anyActiveCeasefire = false;
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    if (f.ceasefireRoundsLeft > 0) {
      f.ceasefireRoundsLeft -= 1;
      if (f.ceasefireRoundsLeft === 0) {
        f.ceasefireWith = null;
      } else {
        anyActiveCeasefire = true;
      }
    }

    // SOUTHAF Dorm Grudge salvage: +2 fence balls if peaceful last round
    if (fid === "faction_06" && state.round > 1 && !f.wasAttackedThisRound) {
      f.ballsRemaining += 2;
    }

    // Slight sub-freezing breath recovery between rounds (stronger under active truce)
    if (state.round > 1 && f.tilt > 0) {
      f.tilt = clampTilt(f.tilt - (anyActiveCeasefire ? 5 : 2));
    }

    f.ballsQueuedThisRound = 0;
    f.ballsLaunchedThisRound = 0;
    f.damageTakenThisRound = 0;
    f.wasAttackedThisRound = false;
    f.perkActiveThisRound = false;
    f.owesFavorTo = null;
    f.scoreAtRoundStart = f.strategicScore;
    f.tiltAtRoundStart = f.tilt;

    // Launch Cap calculation (+4 for SOVWAR Dead Hand, unlimited during SPASEX)
    let cap = f.baseLaunchCap;
    if (fid === "faction_02" && f.absorbedHeavyDamageLastRound) {
      cap += 4;
      f.perkActiveThisRound = true;
    }
    if (state.spasexActive) {
      cap = f.ballsRemaining;
    }
    f.currentLaunchCap = Math.min(cap, f.ballsRemaining);
    f.absorbedHeavyDamageLastRound = false;
  }
  state.whiteBeanieActive = anyActiveCeasefire;
  state.spasexActive = false;

  // Apply lingering fallout tick on damaged targets
  for (const t of state.targets) {
    if (t.intact && t.lingeringFalloutRounds > 0) {
      t.lingeringFalloutRounds -= 1;
      t.hp = Math.max(0, t.hp - 15);
      if (t.hp <= 0) t.intact = false;
    }
  }

  // Apply CRT EndStat Bulletin effects
  switch (state.activeBulletinId) {
    case "bulletin_albania":
      state.factions.faction_02.tilt = clampTilt(state.factions.faction_02.tilt + 10);
      break;
    case "bulletin_flat_tire":
      state.factions.faction_01.currentLaunchCap = Math.max(
        1,
        state.factions.faction_01.currentLaunchCap - 3,
      );
      break;
    case "bulletin_provo": {
      const minorAmnat = state.targets.find(
        (t) => t.ownerId === "faction_01" && t.intact && t.type === "minor_city",
      );
      if (minorAmnat) {
        minorAmnat.hp = 0;
        minorAmnat.intact = false;
      }
      break;
    }
    case "bulletin_refrigerator":
      state.commsScrambledBetweenSuperpowers = true;
      break;
    case "bulletin_red_sea":
      state.factions.faction_03.ballsRemaining += 3;
      state.factions.faction_05.ballsRemaining += 3;
      break;
    default:
      break;
  }
}

export function activateFactionPerk(
  state: MatchState,
  factionId: FactionId,
  targetFactionId?: FactionId,
): { ok: boolean; reason?: string } {
  const f = state.factions[factionId];
  if (f.perkUsesRemaining <= 0) {
    return { ok: false, reason: "No perk uses remaining." };
  }

  // AMNAT: Bilateral Ceasefire
  if (factionId === "faction_01") {
    if (!targetFactionId || targetFactionId === factionId) {
      return { ok: false, reason: "Select a rival faction for ceasefire." };
    }
    const other = state.factions[targetFactionId];
    if (other.bunkerMentalityActive) {
      f.tilt = clampTilt(f.tilt + 10); // AMNAT Performance Anxiety
      return { ok: false, reason: "Target refused alliance (Bunker Mentality)." };
    }
    f.perkUsesRemaining -= 1;
    f.ceasefireWith = targetFactionId;
    f.ceasefireRoundsLeft = 1;
    other.ceasefireWith = factionId;
    other.ceasefireRoundsLeft = 1;
    f.tilt = clampTilt(f.tilt - 15);
    other.tilt = clampTilt(other.tilt - 15);
    state.whiteBeanieActive = true;
    return { ok: true };
  }

  // SOUTHAF: Dorm Grudge Rival Lock
  if (factionId === "faction_06") {
    if (!targetFactionId || targetFactionId === factionId) {
      return { ok: false, reason: "Select a Rival to lock Dorm Grudge." };
    }
    f.perkUsesRemaining -= 1;
    f.rivalFactionId = targetFactionId;
    f.perkActiveThisRound = true;
    return { ok: true };
  }

  // INDPAK: Appeal to God
  if (factionId === "faction_04") {
    f.perkUsesRemaining -= 1;
    f.perkActiveThisRound = true;
    f.disputeFilingsLeft += 1;
    return { ok: true };
  }

  return { ok: false, reason: "Perk is passive or triggered automatically." };
}

export function executeBallTrade(
  state: MatchState,
  senderId: FactionId,
  targetId: FactionId,
  rawAmount = 3,
): { ok: boolean; amount: number; reason?: string } {
  if (state.phase !== "DIPLOMACY" && state.phase !== "LOB_INPUT") {
    return { ok: false, amount: 0, reason: "Ball transfers are only allowed during Diplomacy or Lob Input." };
  }
  if (senderId === targetId) {
    return { ok: false, amount: 0, reason: "Select another faction to receive balls." };
  }
  const amount = Math.max(1, Math.min(10, Math.floor(rawAmount || 1)));
  const from = state.factions[senderId];
  const to = state.factions[targetId];
  const available = from.ballsRemaining - from.ballsQueuedThisRound;
  if (available < amount) {
    return { ok: false, amount: 0, reason: "Insufficient unqueued balls in hopper." };
  }

  from.ballsRemaining -= amount;
  from.currentLaunchCap = Math.min(from.currentLaunchCap, from.ballsRemaining);
  to.ballsRemaining += amount;
  to.tilt = clampTilt(to.tilt - Math.min(8, amount * 2));
  to.mood = deriveMood(to.tilt, to.damageTakenThisRound > 0);
  // A gift of ammunition buys goodwill: hold fire this round, and a friendly vote.
  if (amount >= FAVOR_MIN_BALLS) to.owesFavorTo = senderId;

  return { ok: true, amount };
}

export function validateAndQueueLob(
  state: MatchState,
  factionId: FactionId,
  command: LobCommand,
): { ok: boolean; reason?: string; lobId?: string } {
  const f = state.factions[factionId];
  if (command.shooterFactionId !== factionId) {
    return { ok: false, reason: "Shooter faction mismatch." };
  }

  const cost = WARHEAD_BALL_COST[command.warhead];
  if (f.ballsQueuedThisRound + cost > f.currentLaunchCap) {
    return { ok: false, reason: "Exceeds Turn Launch Cap." };
  }
  if (f.ballsQueuedThisRound + cost > f.ballsRemaining) {
    return { ok: false, reason: "Insufficient tennis balls remaining." };
  }

  const lobId = `lob_r${state.round}_${factionId}_${state.queuedLobs.length + 1}`;
  f.ballsQueuedThisRound += cost;

  // Apply AMNAT Performance Anxiety reticle jitter if active
  const finalCommand: LobCommand =
    factionId === "faction_01" && f.reticleJitterActive
      ? { ...command, azimuth: command.azimuth + 0.035 }
      : command;

  if (factionId === "faction_01") {
    f.reticleJitterActive = false;
  }

  state.queuedLobs.push({
    id: lobId,
    factionId,
    command: finalCommand,
    costBalls: cost,
  });

  return { ok: true, lobId };
}

export function buildBallisticEnvironment(state: MatchState): BallisticEnvironment {
  return {
    wind: state.wind,
    nets: COURT_NETS,
    snowPatches: state.snowPatches,
    targets: state.targets,
    players: state.avatars,
  };
}

/**
 * Resolves all queued lobs deterministically, applies damage, scores, perks,
 * neuroses, and detects Dispute triggers or Meltdown threshold.
 */
export function resolveLobPhase(
  state: MatchState,
  rng: () => number,
): {
  entries: VerifiedLobEntry[];
  triggeredDisputes: MatchState["pendingDisputeQueue"];
  meltdownTriggered: boolean;
} {
  const env = buildBallisticEnvironment(state);
  const entries: VerifiedLobEntry[] = [];
  const triggeredDisputes: {
    cardId: DisputeId;
    filedBy: FactionId;
    referenceLobId: string;
  }[] = [];

  let amnatBombedSovwar = false;
  let sovwarBombedAmnat = false;
  let ceasefireBroken = false;
  let facultyRaid = false;
  const yieldMultiplier = getRoundYield(state.round);

  // Otis Umbrella Typo: pick one lucky strike for 2x yield if active
  const doubleYieldIdx =
    state.doubleYieldActive && state.queuedLobs.length > 0
      ? Math.floor(rng() * state.queuedLobs.length)
      : -1;

  state.queuedLobs.forEach((queued, idx) => {
    const shooter = state.factions[queued.factionId];
    shooter.ballsRemaining = Math.max(0, shooter.ballsRemaining - queued.costBalls);
    shooter.ballsLaunchedThisRound += queued.costBalls;

    const anyDisputing = Object.values(state.factions).some((x) => x.inActiveDispute);
    const modifiers: LobModifiers = {
      windResistanceMultiplier:
        queued.factionId === "faction_02" && shooter.perkActiveThisRound ? 0.75 : 1.0,
      blastRadiusMultiplier:
        queued.factionId === "faction_03" && anyDisputing ? 1.15 : 1.0,
      meltingSnowActive: state.activeHazardId === "hazard_melting_snow",
      flatBallActive: state.activeHazardId === "hazard_flat_bucket",
      nuclearWinterActive: state.nuclearWinterRoundsLeft > 0,
      doubleYieldActive: idx === doubleYieldIdx,
      yieldMultiplier,
    };

    const result = simulateLob(queued.command, env, modifiers);
    const footFault =
      queued.command.power >= FOOT_FAULT_POWER ||
      (state.seats[queued.factionId].isBot && rng() < BOT_FOOT_FAULT_CHANCE);
    const outcome: LobOutcome = {
      applied: [],
      footFault,
      windDriftTargetId: null,
      voided: false,
    };
    const entry: VerifiedLobEntry = {
      id: queued.id,
      factionId: queued.factionId,
      command: queued.command,
      result,
      outcome,
    };
    entries.push(entry);

    // Body Shot handling (The Taboo Shot / SOVWAR Hair-Trigger Escalation)
    if (result.bodyShot) {
      const victim = state.factions[result.bodyShot.victimFactionId];
      victim.wasAttackedThisRound = true;
      if (victim.factionId === "faction_02") {
        // Ann Kittenplan instantly snaps to 100% Tilt!
        victim.tilt = 100;
      } else {
        victim.tilt = clampTilt(victim.tilt + 35);
      }
      state.globalTilt = clampTilt(state.globalTilt + 15);
      triggeredDisputes.push({
        cardId: "dispute_player_gear",
        filedBy: victim.factionId,
        referenceLobId: queued.id,
      });

      const nearGate = state.activeHazardId === "hazard_faculty_footsteps";
      if (raiseFacultyAlert(state, nearGate ? 2 : 1)) facultyRaid = true;
    }

    // Apply target damage
    for (const hit of result.allTargetHits) {
      const target = state.targets.find((t) => t.id === hit.targetId);
      if (!target || !target.intact) continue;

      const victim = state.factions[target.ownerId];

      // Ceasefire violation check
      if (shooter.ceasefireWith === victim.factionId && state.whiteBeanieActive) {
        ceasefireBroken = true;
        triggeredDisputes.push({
          cardId: "dispute_white_beanie",
          filedBy: victim.factionId,
          referenceLobId: queued.id,
        });
      }

      const applied: AppliedTargetDamage = {
        targetId: target.id,
        ownerId: target.ownerId,
        classification: hit.classification,
        damage: 0,
        victimTiltGain: 0,
        falloutAdded: 0,
      };
      outcome.applied.push(applied);
      applyTargetDamage(state, entry, applied, hit.damage);

      if (hit.lingeringFalloutMultiplier > 1) applied.falloutAdded += 2;
      else if (state.nuclearWinterRoundsLeft > 0) applied.falloutAdded += 1;
      target.lingeringFalloutRounds += applied.falloutAdded;

      victim.wasAttackedThisRound = true;

      // AMNAT Performance Anxiety on major city hit
      if (victim.factionId === "faction_01" && target.type === "major_city") {
        victim.reticleJitterActive = true;
      }
      if (
        target.type === "minor_city" &&
        hit.classification !== "DIRECT" &&
        shooter.factionId !== victim.factionId &&
        Math.hypot(state.wind.x, state.wind.z) >= WIND_DRIFT_SPEED
      ) {
        outcome.windDriftTargetId = target.id;
      }

      if (shooter.factionId !== victim.factionId) {
        if (!target.intact) {
          state.globalTilt = clampTilt(
            state.globalTilt + (target.type === "major_city" ? 5 : 3),
          );
        }
        if (shooter.factionId === "faction_01" && victim.factionId === "faction_02") {
          amnatBombedSovwar = true;
        }
        if (shooter.factionId === "faction_02" && victim.factionId === "faction_01") {
          sovwarBombedAmnat = true;
        }
      }
    }

    // Anything arguable about a lob that actually hurt someone else
    for (const g of findLobGrievances(entry)) {
      triggeredDisputes.push({
        cardId: g.cardId,
        filedBy: g.filedBy,
        referenceLobId: entry.id,
      });
    }
  });

  // Heavy snow triggers Real-World Snow = Nuclear Winter dispute opportunity
  if (state.snowLevel >= 65 && state.nuclearWinterRoundsLeft === 0 && rng() < 0.45) {
    triggeredDisputes.push({
      cardId: "dispute_snow_winter",
      filedBy: "faction_04",
      referenceLobId: "weather",
    });
  }

  // One-round effects have now had their round
  state.doubleYieldActive = false;
  if (state.nuclearWinterRoundsLeft > 0) state.nuclearWinterRoundsLeft -= 1;
  for (const fid of FACTION_IDS) state.factions[fid].inActiveDispute = false;

  // IRLIBSYR Spoiler Utility: +25% bonus score if superpowers bombed each other or ceasefire broke
  if ((amnatBombedSovwar && sovwarBombedAmnat) || ceasefireBroken) {
    const irlib = state.factions.faction_05;
    irlib.scoreBonus += 12;
    irlib.strategicScore = computeStrategicScore(irlib);
  }

  // Bulletin Albania check: SOVWAR loses score if < 2 balls launched
  if (
    state.activeBulletinId === "bulletin_albania" &&
    state.factions.faction_02.ballsLaunchedThisRound < 2
  ) {
    const sovwar = state.factions.faction_02;
    sovwar.scoreBonus -= 20;
    sovwar.strategicScore = computeStrategicScore(sovwar);
  }

  // Post-round neurosis checks & mood updates
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];

    // SOVWAR Dead Hand trigger for next round
    if (fid === "faction_02" && f.damageTakenThisRound >= 80) {
      f.absorbedHeavyDamageLastRound = true;
    }

    // SOUTHAF Bunker Mentality check (>30% target HP lost while neutral)
    if (fid === "faction_06" && f.isNeutral && !f.bunkerMentalityActive) {
      const ownTargets = state.targets.filter((t) => t.ownerId === fid);
      const maxTotal = ownTargets.reduce((s, t) => s + t.maxHp, 0);
      const curTotal = ownTargets.reduce((s, t) => s + t.hp, 0);
      if (maxTotal > 0 && (maxTotal - curTotal) / maxTotal > 0.3) {
        f.bunkerMentalityActive = true;
        f.isNeutral = false;
        f.tilt = clampTilt(f.tilt + 20);
      }
    }

    f.mood = deriveMood(f.tilt, f.damageTakenThisRound > 0);
  }

  // Check Meltdown condition
  const anyFactionMaxTilt = FACTION_IDS.some((fid) => state.factions[fid].tilt >= 100);
  const meltdownTriggered =
    state.globalTilt >= 100 || anyFactionMaxTilt || facultyRaid;

  const cappedDisputes = pickAutomaticDisputes(state, triggeredDisputes, rng);
  state.lastRoundResults = entries;
  state.pendingDisputeQueue = cappedDisputes;
  state.meltdownPending = meltdownTriggered;

  return {
    entries,
    triggeredDisputes: cappedDisputes,
    meltdownTriggered,
  };
}

/**
 * Strips hidden faction secrets before broadcasting state to a specific viewer.
 * - REDCHI's queued ball count is hidden during LOB_INPUT (Quiet Second-Strike)
 * - SOUTHAF's rivalFactionId is hidden from other factions (Dorm Grudge)
 */
export function sanitizePublicState(
  state: MatchState,
  viewerRole: SeatRoleId | null,
): PublicMatchState {
  const { queuedLobs, ...rest } = state;

  const queuedLobCounts = {} as Record<FactionId, number | null>;
  const factionsCopy = {} as Record<FactionId, FactionRuntimeState>;

  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    const hideRedchi =
      fid === "faction_03" &&
      state.phase === "LOB_INPUT" &&
      viewerRole !== "faction_03" &&
      viewerRole !== "GAMESTAT";

    queuedLobCounts[fid] = hideRedchi ? null : f.ballsQueuedThisRound;

    factionsCopy[fid] = {
      ...f,
      ballsQueuedThisRound: hideRedchi ? 0 : f.ballsQueuedThisRound,
      rivalFactionId:
        fid === "faction_06" && viewerRole !== "faction_06"
          ? null
          : f.rivalFactionId,
    };
  }

  return {
    ...rest,
    factions: factionsCopy,
    queuedLobCounts,
  };
}
