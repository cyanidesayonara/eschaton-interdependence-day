// packages/shared/src/engine/disputes.ts

import { DISPUTE_MECHANICS } from "../data/disputes";
import type {
  ActiveDisputeState,
  AppliedTargetDamage,
  MatchState,
  SeatRoleId,
  VerifiedLobEntry,
} from "../types/state";
import { FACTION_IDS, type DisputeId, type FactionId } from "../types/theme";
import { clampTilt, computeStrategicScore, deriveMood, raiseFacultyAlert } from "./rules";

const GRAZE_DAMAGE = 65;
const FULL_DAMAGE = 100;
const DOWNGRADED_DAMAGE = 40;

const TILT_PER_DAMAGE = 0.11;
/** Every argument, however petty, winds the whole table up. */
const TILT_PER_DISPUTE = 6;

// ---------------------------------------------------------------------------
// Damage bookkeeping, shared by lob resolution and by rulings that amend it
// ---------------------------------------------------------------------------

/** Applies `amount` damage from one lob to one target and records exactly what changed. */
export function applyTargetDamage(
  state: MatchState,
  entry: VerifiedLobEntry,
  record: AppliedTargetDamage,
  amount: number,
): void {
  const target = state.targets.find((t) => t.id === record.targetId);
  if (!target || amount <= 0) return;
  const dealt = Math.min(target.hp, Math.round(amount));
  if (dealt <= 0) return;

  target.hp -= dealt;
  if (target.hp <= 0) target.intact = false;
  record.damage += dealt;

  const shooter = state.factions[entry.factionId];
  const victim = state.factions[record.ownerId];
  victim.damageTakenThisRound += dealt;
  if (shooter.factionId === victim.factionId) return;

  const tilt = Math.round(dealt * TILT_PER_DAMAGE);
  victim.tilt = clampTilt(victim.tilt + tilt);
  record.victimTiltGain += tilt;
  shooter.damageDealtTotal += dealt;
  victim.damageSustainedTotal += dealt;
  shooter.strategicScore = computeStrategicScore(shooter);
  victim.strategicScore = computeStrategicScore(victim);
}

/** Takes back `fraction` of what a lob did to one target. */
function refundTargetDamage(
  state: MatchState,
  entry: VerifiedLobEntry,
  record: AppliedTargetDamage,
  fraction: number,
): void {
  const target = state.targets.find((t) => t.id === record.targetId);
  if (!target) return;
  const share = (v: number): number => Math.round(v * fraction);
  const hp = share(record.damage);
  const tilt = share(record.victimTiltGain);
  const fallout = share(record.falloutAdded);

  target.hp = Math.min(target.maxHp, target.hp + hp);
  target.intact = target.hp > 0;
  target.lingeringFalloutRounds = Math.max(0, target.lingeringFalloutRounds - fallout);

  const shooter = state.factions[entry.factionId];
  const victim = state.factions[record.ownerId];
  if (shooter.factionId !== victim.factionId) {
    shooter.damageDealtTotal = Math.max(0, shooter.damageDealtTotal - hp);
    victim.damageSustainedTotal = Math.max(0, victim.damageSustainedTotal - hp);
    shooter.strategicScore = computeStrategicScore(shooter);
    victim.strategicScore = computeStrategicScore(victim);
  }
  victim.tilt = clampTilt(victim.tilt - tilt);
  victim.damageTakenThisRound = Math.max(0, victim.damageTakenThisRound - hp);

  record.damage -= hp;
  record.victimTiltGain -= tilt;
  record.falloutAdded -= fallout;
}

function voidLob(state: MatchState, entry: VerifiedLobEntry): void {
  for (const rec of entry.outcome.applied) refundTargetDamage(state, entry, rec, 1);
  entry.outcome.voided = true;
}

// ---------------------------------------------------------------------------
// Who may complain about what
// ---------------------------------------------------------------------------

export interface DisputeOption {
  readonly cardId: DisputeId;
  readonly filedBy: FactionId;
  readonly referenceLobId?: string;
  /** The faction whose lob is being challenged, if any. */
  readonly against: FactionId | null;
  /** Damage at stake for the filer. */
  readonly damageAtStake: number;
}

/** Every rule a lob arguably broke, one entry per card, filed by whoever it hurt most. */
export function findLobGrievances(entry: VerifiedLobEntry): DisputeOption[] {
  if (entry.outcome.voided) return [];
  const hurt = entry.outcome.applied
    .filter((a) => a.ownerId !== entry.factionId && a.damage > 0)
    .sort((a, b) => b.damage - a.damage);
  const worst = hurt[0];
  if (!worst) return [];

  const lobDamageTo = (fid: FactionId): number =>
    hurt.filter((h) => h.ownerId === fid).reduce((sum, h) => sum + h.damage, 0);
  const make = (cardId: DisputeId, filedBy: FactionId, stake: number): DisputeOption => ({
    cardId,
    filedBy,
    referenceLobId: entry.id,
    against: entry.factionId,
    damageAtStake: stake,
  });

  const out: DisputeOption[] = [];
  if (entry.outcome.footFault) {
    out.push(make("dispute_foot_fault", worst.ownerId, lobDamageTo(worst.ownerId)));
  }
  const drift = hurt.find((h) => h.targetId === entry.outcome.windDriftTargetId);
  if (drift) out.push(make("dispute_wind_drift", drift.ownerId, drift.damage));
  if (entry.result.disputeTriggers.includes("dispute_bald_dud")) {
    out.push(make("dispute_bald_dud", worst.ownerId, lobDamageTo(worst.ownerId)));
  }
  const graze = hurt.find((h) => h.classification === "GRAZE");
  if (graze) out.push(make("dispute_karachi_graze", graze.ownerId, graze.damage));
  return out;
}

export function disputeKey(cardId: DisputeId, referenceLobId?: string): string {
  return `${cardId}:${referenceLobId ?? "weather"}`;
}

/** Disputes `factionId` could file right now, most valuable first. */
export function getFileableDisputes(
  state: Pick<
    MatchState,
    | "phase"
    | "factions"
    | "lastRoundResults"
    | "snowLevel"
    | "globalTilt"
    | "nuclearWinterRoundsLeft"
    | "doubleYieldActive"
    | "ruledDisputeKeys"
    | "round"
  >,
  factionId: FactionId,
): DisputeOption[] {
  if (state.phase !== "DIPLOMACY" && state.phase !== "AUDIT") return [];
  if (state.factions[factionId].disputeFilingsLeft <= 0) return [];

  const options: DisputeOption[] = [];
  for (const entry of state.lastRoundResults) {
    for (const g of findLobGrievances(entry)) {
      if (g.filedBy === factionId) options.push(g);
    }
  }
  options.sort((a, b) => b.damageAtStake - a.damageAtStake);

  const weather = `r${state.round}`;
  if (state.snowLevel >= 30 && state.nuclearWinterRoundsLeft === 0) {
    options.push({
      cardId: "dispute_snow_winter",
      filedBy: factionId,
      referenceLobId: weather,
      against: null,
      damageAtStake: 0,
    });
  }
  if ((state.snowLevel >= 45 || state.globalTilt >= 30) && !state.doubleYieldActive) {
    options.push({
      cardId: "dispute_umbrella_typo",
      filedBy: factionId,
      referenceLobId: weather,
      against: null,
      damageAtStake: 0,
    });
  }
  return options.filter(
    (o) => !state.ruledDisputeKeys.includes(disputeKey(o.cardId, o.referenceLobId)),
  );
}

type PendingDispute = MatchState["pendingDisputeQueue"][number];

const SERIOUS: ReadonlySet<DisputeId> = new Set<DisputeId>([
  "dispute_white_beanie",
  "dispute_player_gear",
]);

/**
 * Of everything arguable this round, picks what the table actually stops for:
 * serious breaches always, plus at most one petty complaint. Human players
 * choose their own battles through the dispute picker, so bots file for bots.
 */
export function pickAutomaticDisputes(
  state: MatchState,
  triggered: readonly { cardId: DisputeId; filedBy: FactionId; referenceLobId: string }[],
  rng: () => number,
): PendingDispute[] {
  const seen = new Set<DisputeId>();
  const serious: PendingDispute[] = [];
  const petty: PendingDispute[] = [];
  for (const d of triggered) {
    if (SERIOUS.has(d.cardId)) {
      if (!seen.has(d.cardId)) serious.push(d);
      seen.add(d.cardId);
    } else if (state.seats[d.filedBy].isBot) {
      petty.push(d);
    }
  }
  // Prefer rarer cards so a match is not an endless string of the same argument.
  const kinds = [...new Set(petty.map((d) => d.cardId))];
  const chosenKind = kinds[Math.floor(rng() * kinds.length)];
  const pool = petty.filter((d) => d.cardId === chosenKind);
  const chosen = pool[Math.floor(rng() * pool.length)];
  const wantsToArgue = rng() < 0.7;
  return [...serious, ...(chosen && wantsToArgue ? [chosen] : [])].slice(0, 2);
}

// ---------------------------------------------------------------------------
// Filing, voting and ruling
// ---------------------------------------------------------------------------

export function openDispute(
  state: MatchState,
  cardId: DisputeId,
  filedBy: FactionId,
  nowMs: number,
  durationMs = 15000,
  referenceLobId?: string,
): { facultyRaid: boolean } {
  state.disputeReturnPhase = state.phase === "DIPLOMACY" ? "DIPLOMACY" : "AUDIT";
  state.factions[filedBy].inActiveDispute = true;
  state.globalTilt = clampTilt(state.globalTilt + TILT_PER_DISPUTE);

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

  // Shouting while the faculty are listening carries
  const overheard =
    state.activeHazardId === "hazard_faculty_footsteps" && state.globalTilt >= 45;
  return { facultyRaid: overheard ? raiseFacultyAlert(state) : false };
}

/** Validates and spends one of a faction's formal objections. */
export function claimDisputeFiling(
  state: MatchState,
  factionId: FactionId,
  cardId: DisputeId,
  referenceLobId?: string,
): { ok: boolean; reason?: "NO_FILINGS" | "NO_GROUNDS"; option?: DisputeOption } {
  if (state.factions[factionId].disputeFilingsLeft <= 0) {
    return { ok: false, reason: "NO_FILINGS" };
  }
  const option = getFileableDisputes(state, factionId).find(
    (o) => o.cardId === cardId && (!referenceLobId || o.referenceLobId === referenceLobId),
  );
  if (!option) return { ok: false, reason: "NO_GROUNDS" };
  state.factions[factionId].disputeFilingsLeft -= 1;
  return { ok: true, option };
}

export function getDisputedLob(
  state: Pick<MatchState, "lastRoundResults">,
  dispute: Pick<ActiveDisputeState, "referenceLobId">,
): VerifiedLobEntry | null {
  return state.lastRoundResults.find((l) => l.id === dispute.referenceLobId) ?? null;
}

/** The ruling each involved faction is rooting for; null for neutral bystanders. */
export function getInterestedRuling(
  state: Pick<MatchState, "lastRoundResults">,
  dispute: Pick<ActiveDisputeState, "id" | "filedBy" | "referenceLobId">,
  factionId: FactionId,
): "A" | "B" | null {
  const forFiler = DISPUTE_MECHANICS[dispute.id].filerRuling;
  if (factionId === dispute.filedBy) return forFiler;
  const lob = getDisputedLob(state, dispute);
  if (lob && lob.factionId === factionId) return forFiler === "A" ? "B" : "A";
  return null;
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

/** REDCHI's vote is ignored; INDPAK's counts double while Appeal to God is invoked. */
export function getVoteWeight(
  state: Pick<MatchState, "factions">,
  factionId: FactionId,
): number {
  if (factionId === "faction_03") return 0;
  if (factionId === "faction_04" && state.factions.faction_04.perkActiveThisRound) return 2;
  return 1;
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

  let ruling: "A" | "B";
  if (dispute.gamestatRuling) {
    ruling = dispute.gamestatRuling;
  } else {
    let scoreA = 0;
    let scoreB = 0;
    for (const fid of FACTION_IDS) {
      const vote = dispute.votes[fid];
      if (vote === "A") scoreA += getVoteWeight(state, fid);
      else if (vote === "B") scoreB += getVoteWeight(state, fid);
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

  const lob = getDisputedLob(state, dispute);
  const shooter = lob ? state.factions[lob.factionId] : null;
  const recordsAgainstFiler =
    lob?.outcome.applied.filter((a) => a.ownerId === dispute.filedBy) ?? [];
  const fineShooter = (balls: number) => {
    if (shooter) shooter.ballsRemaining = Math.max(0, shooter.ballsRemaining - balls);
  };

  switch (dispute.id) {
    case "dispute_snow_winter":
      if (ruling === "A") {
        addFactionTilt(dispute.filedBy, 15);
      } else {
        state.nuclearWinterRoundsLeft = 2;
        globalTiltDelta += 12;
      }
      break;
    case "dispute_karachi_graze": {
      const grazes = recordsAgainstFiler.filter((a) => a.classification === "GRAZE");
      if (ruling === "A") {
        // Upgraded from a graze to a full direct hit
        for (const g of grazes) {
          if (lob) applyTargetDamage(state, lob, g, g.damage * (FULL_DAMAGE / GRAZE_DAMAGE - 1));
        }
        addFactionTilt(dispute.filedBy, 10);
      } else {
        for (const g of grazes) {
          if (lob) refundTargetDamage(state, lob, g, 1 - DOWNGRADED_DAMAGE / GRAZE_DAMAGE);
        }
        if (lob) addFactionTilt(lob.factionId, 10);
      }
      break;
    }
    case "dispute_player_gear":
      if (ruling === "A") fineShooter(5);
      else globalTiltDelta += 25;
      break;
    case "dispute_wind_drift":
      if (ruling === "A") {
        const drifted = recordsAgainstFiler.find(
          (a) => a.targetId === lob?.outcome.windDriftTargetId,
        );
        if (lob && drifted) refundTargetDamage(state, lob, drifted, 1);
      } else if (shooter) {
        shooter.ballsRemaining += 2;
      }
      break;
    case "dispute_foot_fault":
      if (ruling === "A") {
        if (lob) voidLob(state, lob);
        fineShooter(1);
      } else {
        addFactionTilt(dispute.filedBy, 10);
      }
      break;
    case "dispute_bald_dud":
      if (ruling === "A") {
        if (lob) voidLob(state, lob);
      } else {
        for (const a of recordsAgainstFiler) {
          const t = state.targets.find((x) => x.id === a.targetId);
          if (t?.intact) {
            t.lingeringFalloutRounds += 2;
            a.falloutAdded += 2;
          }
        }
      }
      break;
    case "dispute_white_beanie":
      if (ruling === "A") {
        fineShooter(4);
      } else {
        state.whiteBeanieActive = false;
        for (const fid of FACTION_IDS) {
          const f = state.factions[fid];
          f.ceasefireWith = null;
          f.ceasefireRoundsLeft = 0;
          f.baseLaunchCap += 4;
        }
        globalTiltDelta += 15;
      }
      break;
    case "dispute_umbrella_typo":
      if (ruling === "A") {
        globalTiltDelta -= 10;
      } else {
        state.doubleYieldActive = true;
        globalTiltDelta += 10;
      }
      break;
  }

  state.globalTilt = clampTilt(state.globalTilt + globalTiltDelta);
  state.ruledDisputeKeys = [
    ...state.ruledDisputeKeys.slice(-30),
    disputeKey(dispute.id, dispute.referenceLobId),
  ];
  // Favors are spent once the vote they bought has been cast
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    if (f.owesFavorTo && getInterestedRuling(state, dispute, f.owesFavorTo)) {
      f.owesFavorTo = null;
    }
    f.mood = deriveMood(f.tilt, f.damageTakenThisRound > 0);
  }
  state.activeDispute = null;

  return {
    cardId: dispute.id,
    ruling,
    tiltDeltas,
    globalTiltDelta,
    meltdownTriggered:
      state.globalTilt >= 100 || FACTION_IDS.some((fid) => state.factions[fid].tilt >= 100),
  };
}
