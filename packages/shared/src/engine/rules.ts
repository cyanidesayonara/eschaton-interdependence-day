// packages/shared/src/engine/rules.ts

import {
  COURT_BOUNDS,
  COURT_NETS,
  FACTION_BASELINES,
  createInitialAvatars,
  createInitialTargets,
} from "../data/courtLayout";
import {
  ALL_BULLETIN_IDS,
  ALL_HAZARD_IDS,
  DISPUTE_MECHANICS,
} from "../data/disputes";
import type {
  CharacterMood,
  FactionRuntimeState,
  MatchState,
  MeltdownPlayerState,
  PublicMatchState,
  SeatAssignment,
  SeatRoleId,
  VerifiedLobEntry,
} from "../types/state";
import {
  FACTION_IDS,
  type DisputeId,
  type EndingId,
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

const DEFAULT_PERK_USES: Record<FactionId, number> = {
  faction_01: 1, // Bilateral Ceasefire
  faction_02: 99, // Dead Hand Retaliation (passive trigger)
  faction_03: 99, // Quiet Second-Strike (passive)
  faction_04: 2, // Appeal to God (2x per match)
  faction_05: 99, // Spoiler Utility / Rogue Airburst
  faction_06: 1, // Dorm Grudge rival lock
};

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
    meltdown: null,
    chatLog: [],
    endingId: null,
    winnerFactionId: null,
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
  state.doubleYieldActive = false;
  state.commsScrambledBetweenSuperpowers = false;

  if (state.nuclearWinterRoundsLeft > 0) {
    state.nuclearWinterRoundsLeft -= 1;
  }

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

  // Roll Court Hazard & EndStat Bulletin
  const hazardIdx = Math.floor(rng() * ALL_HAZARD_IDS.length);
  const bulletinIdx = Math.floor(rng() * ALL_BULLETIN_IDS.length);
  state.activeHazardId = ALL_HAZARD_IDS[hazardIdx] ?? null;
  state.activeBulletinId = ALL_BULLETIN_IDS[bulletinIdx] ?? null;

  // Roll wind vector (amplified during Crosswind Squall)
  const windMag =
    state.activeHazardId === "hazard_crosswind_squall"
      ? 8.5 + rng() * 4.5
      : 1.5 + rng() * 5.0;
  const windAngle = rng() * Math.PI * 2;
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
    f.inActiveDispute = false;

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
  triggeredDisputes: { cardId: DisputeId; filedBy: FactionId; referenceLobId: string }[];
  meltdownTriggered: boolean;
  facultyShutdownTriggered: boolean;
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
  let facultyShutdownTriggered = false;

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
    };

    const result = simulateLob(queued.command, env, modifiers);
    entries.push({
      id: queued.id,
      factionId: queued.factionId,
      command: queued.command,
      result,
    });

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
      state.globalTilt = clampTilt(state.globalTilt + 20);
      triggeredDisputes.push({
        cardId: "dispute_player_gear",
        filedBy: victim.factionId,
        referenceLobId: queued.id,
      });

      if (state.activeHazardId === "hazard_faculty_footsteps") {
        facultyShutdownTriggered = true;
      }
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

      target.hp = Math.max(0, target.hp - hit.damage);
      if (hit.lingeringFalloutMultiplier > 1) {
        target.lingeringFalloutRounds += 2;
      } else if (state.nuclearWinterRoundsLeft > 0) {
        target.lingeringFalloutRounds += 1;
      }

      if (target.hp <= 0) {
        target.intact = false;
      }

      victim.damageTakenThisRound += hit.damage;
      victim.wasAttackedThisRound = true;

      // AMNAT Performance Anxiety on major city hit
      if (victim.factionId === "faction_01" && target.type === "major_city") {
        victim.reticleJitterActive = true;
      }

      // Strategic Score award (no points for hitting own territory)
      if (shooter.factionId !== victim.factionId) {
        shooter.strategicScore += Math.round(hit.damage * 0.5);
        victim.strategicScore = Math.max(0, victim.strategicScore - Math.round(hit.damage * 0.35));
        victim.tilt = clampTilt(victim.tilt + Math.round(hit.damage * 0.075));
        if (!target.intact && target.type === "major_city") {
          state.globalTilt = clampTilt(state.globalTilt + 2);
        }

        if (shooter.factionId === "faction_01" && victim.factionId === "faction_02") {
          amnatBombedSovwar = true;
        }
        if (shooter.factionId === "faction_02" && victim.factionId === "faction_01") {
          sovwarBombedAmnat = true;
        }
      }
    }

    // Queue non-body-shot dispute triggers (Karachi graze, Dead & Bald Dud)
    for (const dId of result.disputeTriggers) {
      if (dId !== "dispute_player_gear") {
        const defender = result.allTargetHits[0]?.ownerId ?? queued.factionId;
        triggeredDisputes.push({
          cardId: dId,
          filedBy: defender,
          referenceLobId: queued.id,
        });
      }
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

  // IRLIBSYR Spoiler Utility: +25% bonus score if superpowers bombed each other or ceasefire broke
  if ((amnatBombedSovwar && sovwarBombedAmnat) || ceasefireBroken) {
    const irlib = state.factions.faction_05;
    irlib.strategicScore += Math.max(15, Math.round(irlib.strategicScore * 0.25));
  }

  // Bulletin Albania check: SOVWAR loses score if < 2 balls launched
  if (
    state.activeBulletinId === "bulletin_albania" &&
    state.factions.faction_02.ballsLaunchedThisRound < 2
  ) {
    state.factions.faction_02.strategicScore = Math.max(
      0,
      state.factions.faction_02.strategicScore - 20,
    );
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
  const meltdownTriggered = state.globalTilt >= 100 || anyFactionMaxTilt;

  const cappedDisputes = triggeredDisputes.slice(0, 2); // Cap at 2 disputes/round for snappy pacing
  state.lastRoundResults = entries;
  state.pendingDisputeQueue = cappedDisputes;

  return {
    entries,
    triggeredDisputes: cappedDisputes,
    meltdownTriggered,
    facultyShutdownTriggered,
  };
}

export function openDispute(
  state: MatchState,
  cardId: DisputeId,
  filedBy: FactionId,
  nowMs: number,
  durationMs = 15000,
  referenceLobId?: string,
): { facultyShutdown: boolean } {
  state.factions[filedBy].inActiveDispute = true;

  // INDPAK Neurosis: Map-Territory Blindness (+10% Tilt to everyone else)
  if (filedBy === "faction_04") {
    for (const fid of FACTION_IDS) {
      if (fid !== "faction_04") {
        const bonus = fid === "faction_02" ? 13 : 10; // SOVWAR +25% dispute tilt
        state.factions[fid].tilt = clampTilt(state.factions[fid].tilt + bonus);
      }
    }
  }

  const votes: Partial<Record<FactionId, "A" | "B">> = {};
  // SOUTHAF Bunker Mentality auto-votes Maximum Chaos
  if (state.factions.faction_06.bunkerMentalityActive) {
    votes.faction_06 = DISPUTE_MECHANICS[cardId].chaosRuling;
  }

  state.activeDispute = {
    id: cardId,
    filedBy,
    referenceLobId,
    votes,
    endsAt: nowMs + durationMs,
  };

  const facultyShutdown =
    state.activeHazardId === "hazard_faculty_footsteps" && state.globalTilt >= 65;

  return { facultyShutdown };
}

export function castDisputeVote(
  state: MatchState,
  voterRole: SeatRoleId,
  ruling: "A" | "B",
): boolean {
  if (!state.activeDispute) return false;
  if (voterRole === "GAMESTAT") {
    state.activeDispute.gamestatRuling = ruling;
    return true;
  }
  state.activeDispute.votes[voterRole] = ruling;
  return true;
}

export function resolveActiveDispute(state: MatchState): {
  cardId: DisputeId;
  ruling: "A" | "B";
  tiltDeltas: Partial<Record<FactionId, number>>;
  globalTiltDelta: number;
  meltdownTriggered: boolean;
} | null {
  const dispute = state.activeDispute;
  if (!dispute) return null;

  // Human GAMESTAT overrides table vote; otherwise tally votes with REDCHI -1 penalty
  let ruling: "A" | "B";
  if (dispute.gamestatRuling) {
    ruling = dispute.gamestatRuling;
  } else {
    let scoreA = 0;
    let scoreB = 0;
    for (const fid of FACTION_IDS) {
      const vote = dispute.votes[fid];
      if (!vote) continue;
      // REDCHI Zero Diplomatic Clout: -1 vote weight (counts as 0 instead of 1)
      const weight = fid === "faction_03" ? 0 : 1;
      if (vote === "A") scoreA += weight;
      else scoreB += weight;
    }
    ruling = scoreB > scoreA ? "B" : "A";
  }

  const tiltDeltas: Partial<Record<FactionId, number>> = {};
  let globalTiltDelta = 0;

  const addFactionTilt = (fid: FactionId, amount: number) => {
    const mult = fid === "faction_02" && amount > 0 ? 1.25 : 1.0; // SOVWAR Hair-Trigger
    const delta = Math.round(amount * mult);
    state.factions[fid].tilt = clampTilt(state.factions[fid].tilt + delta);
    tiltDeltas[fid] = (tiltDeltas[fid] ?? 0) + delta;
  };

  switch (dispute.id) {
    case "dispute_snow_winter":
      if (ruling === "A") {
        addFactionTilt(dispute.filedBy, 15);
      } else {
        state.nuclearWinterRoundsLeft = 2;
        globalTiltDelta += 20;
      }
      break;
    case "dispute_karachi_graze":
      if (ruling === "A") {
        addFactionTilt(dispute.filedBy, 20);
      } else {
        // Refund 60% of graze damage as goodwill score adjustment
        state.factions[dispute.filedBy].strategicScore += 15;
        globalTiltDelta += 8;
      }
      break;
    case "dispute_player_gear":
      if (ruling === "A") {
        // Fine attacker 5 balls if identifiable from lastRoundResults
        const lob = state.lastRoundResults.find((l) => l.id === dispute.referenceLobId);
        if (lob) {
          state.factions[lob.factionId].ballsRemaining = Math.max(
            0,
            state.factions[lob.factionId].ballsRemaining - 5,
          );
        }
      } else {
        globalTiltDelta += 25;
      }
      break;
    case "dispute_wind_drift":
      if (ruling === "A") {
        globalTiltDelta += 8;
      } else {
        const lob = state.lastRoundResults.find((l) => l.id === dispute.referenceLobId);
        if (lob) state.factions[lob.factionId].ballsRemaining += 1;
      }
      break;
    case "dispute_foot_fault":
      if (ruling === "A") {
        const lob = state.lastRoundResults.find((l) => l.id === dispute.referenceLobId);
        if (lob) {
          state.factions[lob.factionId].ballsRemaining = Math.max(
            0,
            state.factions[lob.factionId].ballsRemaining - 1,
          );
        }
      } else {
        addFactionTilt(dispute.filedBy, 10);
      }
      break;
    case "dispute_bald_dud":
      if (ruling === "B") {
        // Apply extra lingering fallout to nearest target
        const t = state.targets.find((x) => x.ownerId === dispute.filedBy && x.intact);
        if (t) t.lingeringFalloutRounds += 2;
      }
      break;
    case "dispute_white_beanie":
      if (ruling === "A") {
        const lob = state.lastRoundResults.find((l) => l.id === dispute.referenceLobId);
        if (lob) {
          state.factions[lob.factionId].ballsRemaining = Math.max(
            0,
            state.factions[lob.factionId].ballsRemaining - 4,
          );
        }
      } else {
        state.whiteBeanieActive = false;
        state.spasexActive = true;
        for (const fid of FACTION_IDS) {
          state.factions[fid].ceasefireWith = null;
          state.factions[fid].ceasefireRoundsLeft = 0;
          state.factions[fid].baseLaunchCap += 4;
        }
        globalTiltDelta += 18;
      }
      break;
    case "dispute_umbrella_typo":
      if (ruling === "A") {
        globalTiltDelta -= 10;
      } else {
        state.doubleYieldActive = true;
        globalTiltDelta += 15;
      }
      break;
  }

  state.globalTilt = clampTilt(state.globalTilt + globalTiltDelta);
  state.activeDispute = null;

  for (const fid of FACTION_IDS) {
    state.factions[fid].mood = deriveMood(
      state.factions[fid].tilt,
      state.factions[fid].damageTakenThisRound > 0,
    );
  }

  const meltdownTriggered =
    state.globalTilt >= 100 ||
    FACTION_IDS.some((fid) => state.factions[fid].tilt >= 100);

  return {
    cardId: dispute.id,
    ruling,
    tiltDeltas,
    globalTiltDelta,
    meltdownTriggered,
  };
}

export function initializeMeltdown(state: MatchState, nowMs: number, durationMs = 20000): void {
  const players = {} as Record<SeatRoleId, MeltdownPlayerState>;

  for (const fid of FACTION_IDS) {
    const pos = FACTION_BASELINES[fid];
    players[fid] = {
      roleId: fid,
      x: pos.x,
      z: pos.z,
      vx: 0,
      vz: 0,
      hitsTaken: 0,
      eliminated: false,
      cooldownUntil: 0,
    };
  }

  players.GAMESTAT = {
    roleId: "GAMESTAT",
    x: COURT_BOUNDS.GAMESTAT_CART_POS.x,
    z: COURT_BOUNDS.GAMESTAT_CART_POS.z,
    vx: 0,
    vz: 0,
    hitsTaken: 0,
    eliminated: false,
    cooldownUntil: 0,
  };

  const startDist =
    state.activeHazardId === "hazard_faculty_footsteps" ? 65 : 100;

  state.phase = "MELTDOWN";
  state.phaseEndsAt = nowMs + durationMs;
  state.meltdown = {
    startedAt: nowMs,
    endsAt: nowMs + durationMs,
    deLintDistance: startDist,
    players,
    balls: [],
  };
}

export function computeDeLintDistance(state: MatchState, nowMs: number): number {
  const m = state.meltdown;
  if (!m) return 100;
  const startDist =
    state.activeHazardId === "hazard_faculty_footsteps" ? 65 : 100;
  const duration = Math.max(1, m.endsAt - m.startedAt);
  const elapsedFrac = Math.max(0, Math.min(1, (nowMs - m.startedAt) / duration));
  return Math.max(0, Math.round(startDist - elapsedFrac * 85));
}

export function evaluateMatchEnding(
  state: MatchState,
  forcedFacultyShutdown = false,
): { endingId: EndingId; winnerFactionId: FactionId | null } {
  if (forcedFacultyShutdown) {
    state.endingId = "faculty_shutdown";
    state.winnerFactionId = null;
    return { endingId: "faculty_shutdown", winnerFactionId: null };
  }

  if (state.meltdown) {
    const survivors = FACTION_IDS.filter(
      (fid) => !state.meltdown!.players[fid].eliminated,
    );
    if (survivors.length === 1) {
      const winner = survivors[0] ?? null;
      state.endingId = "meltdown_survivor";
      state.winnerFactionId = winner;
      return { endingId: "meltdown_survivor", winnerFactionId: winner };
    }
    if (state.meltdown.deLintDistance <= 0) {
      state.endingId = "faculty_shutdown";
      state.winnerFactionId = null;
      return { endingId: "faculty_shutdown", winnerFactionId: null };
    }
    // Highest remaining HP/lowest hits among survivors
    const ranked = [...survivors].sort((a, b) => {
      const pa = state.meltdown!.players[a];
      const pb = state.meltdown!.players[b];
      if (pa.hitsTaken !== pb.hitsTaken) return pa.hitsTaken - pb.hitsTaken;
      return state.factions[b].strategicScore - state.factions[a].strategicScore;
    });
    const winner = ranked[0] ?? null;
    state.endingId = "meltdown_survivor";
    state.winnerFactionId = winner;
    return { endingId: "meltdown_survivor", winnerFactionId: winner };
  }

  // Standard Round 8 scoring: Strategic Score + intact target HP bonus
  const scores = FACTION_IDS.map((fid) => {
    const intactHp = state.targets
      .filter((t) => t.ownerId === fid && t.intact)
      .reduce((sum, t) => sum + t.hp, 0);
    return {
      fid,
      total: state.factions[fid].strategicScore + Math.round(intactHp * 0.4),
    };
  }).sort((a, b) => b.total - a.total);

  const winner = scores[0]?.fid ?? "faction_01";
  const endingId: EndingId =
    state.nuclearWinterRoundsLeft > 0 ? "nuclear_winter_gambit" : "strategic_victory";

  state.endingId = endingId;
  state.winnerFactionId = winner;
  return { endingId, winnerFactionId: winner };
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
