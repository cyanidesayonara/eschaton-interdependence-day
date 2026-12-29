import { describe, expect, it } from "vitest";
import { COURT_NETS, FACTION_BASELINES, createSeededRng } from "../data/courtLayout";
import type { MatchState, VerifiedLobEntry } from "../types/state";
import { FACTION_IDS, type FactionId } from "../types/theme";
import { type LobCommand, simulateLob } from "./ballistics";
import {
  type BotAttention,
  chooseBotDiplomacyPerk,
  chooseBotDisputeVote,
  chooseBotLobs,
  computeBotMeltdownInput,
} from "./bots";
import {
  applyTargetDamage,
  castDisputeVote,
  claimDisputeFiling,
  getFileableDisputes,
  openDispute,
  resolveActiveDispute,
} from "./disputes";
import {
  MELTDOWN,
  applyMeltdownInput,
  evaluateMatchEnding,
  initializeMeltdown,
  stepMeltdown,
} from "./meltdown";
import { buildRoundRecap } from "./recap";
import {
  FOOT_FAULT_POWER,
  MAX_FACULTY_ALERT,
  activateFactionPerk,
  computeStrategicScore,
  createInitialMatchState,
  executeBallTrade,
  resolveLobPhase,
  startNewRound,
  validateAndQueueLob,
} from "./rules";

function flatShot(from: FactionId, to: FactionId, elevation: number, power: number): LobCommand {
  const a = FACTION_BASELINES[from];
  const b = FACTION_BASELINES[to];
  return {
    shooterFactionId: from,
    origin: { x: a.x, y: 1.5, z: a.z },
    azimuth: Math.atan2(b.x - a.x, -(b.z - a.z)),
    elevation,
    power,
    topspin: 0,
    sidespin: 0,
    warhead: "STANDARD_5MT",
  };
}

/** A round-4 state where AMNAT has just hit SOVWAR's first target for `damage`. */
function stateWithHit(
  damage: number,
  overrides: Partial<VerifiedLobEntry["outcome"]> = {},
  classification: "DIRECT" | "GRAZE" = "DIRECT",
): { state: MatchState; entry: VerifiedLobEntry } {
  const state = createInitialMatchState("TEST", "hit");
  state.round = 4;
  state.phase = "AUDIT";
  const target = state.targets.find((t) => t.ownerId === "faction_02")!;
  const command = flatShot("faction_01", "faction_02", 0.7, 0.6);
  const entry: VerifiedLobEntry = {
    id: "lob_1",
    factionId: "faction_01",
    command,
    result: simulateLob(command, {
      wind: { x: 0, y: 0, z: 0 },
      nets: COURT_NETS,
      snowPatches: [],
      targets: [],
      players: [],
    }),
    outcome: { applied: [], footFault: false, windDriftTargetId: null, voided: false, ...overrides },
  };
  const record = {
    targetId: target.id,
    ownerId: target.ownerId,
    classification,
    damage: 0,
    victimTiltGain: 0,
    falloutAdded: 0,
  };
  entry.outcome.applied.push(record);
  applyTargetDamage(state, entry, record, damage);
  state.lastRoundResults = [entry];
  return { state, entry };
}

function rule(state: MatchState, ruling: "A" | "B") {
  for (const fid of FACTION_IDS) castDisputeVote(state, fid, ruling);
  return resolveActiveDispute(state);
}

describe("body shots", () => {
  const env = {
    wind: { x: 0, y: 0, z: 0 },
    nets: COURT_NETS,
    snowPatches: [],
    targets: [],
    players: createInitialMatchState("T", "t").avatars,
  };

  it("counts a line drive but lets a looping lob drop past", () => {
    const drive = simulateLob(flatShot("faction_05", "faction_02", 0.25, 0.88), env);
    expect(drive.bodyShot?.victimFactionId).toBe("faction_02");

    // Sweep steep lobs right through the same player: none may count
    for (let power = 0.2; power <= 0.9; power += 0.01) {
      const lob = simulateLob(flatShot("faction_05", "faction_02", 0.85, power), env);
      expect(lob.bodyShot).toBeNull();
    }
  });
});

describe("rulings do what the card says", () => {
  it("voids a foot-faulted or dud strike completely", () => {
    for (const card of ["dispute_foot_fault", "dispute_bald_dud"] as const) {
      const { state, entry } = stateWithHit(80, { footFault: true });
      const target = state.targets.find((t) => t.ownerId === "faction_02")!;
      expect(target.hp).toBe(target.maxHp - 80);
      expect(state.factions.faction_02.strategicScore).toBeLessThan(100);

      openDispute(state, card, "faction_02", 0, 1, entry.id);
      rule(state, "A");
      expect(target.hp).toBe(target.maxHp);
      expect(state.factions.faction_01.strategicScore).toBe(100);
      expect(state.factions.faction_02.strategicScore).toBe(100);
    }
  });

  it("brings a destroyed target back when the strike is struck from the record", () => {
    const { state, entry } = stateWithHit(500, { footFault: true });
    const target = state.targets.find((t) => t.ownerId === "faction_02")!;
    expect(target.intact).toBe(false);
    openDispute(state, "dispute_foot_fault", "faction_02", 0, 1, entry.id);
    rule(state, "A");
    expect(target.intact).toBe(true);
    expect(target.hp).toBe(target.maxHp);
  });

  it("raises or lowers a graze to the promised damage", () => {
    const up = stateWithHit(65, {}, "GRAZE");
    openDispute(up.state, "dispute_karachi_graze", "faction_02", 0, 1, "lob_1");
    rule(up.state, "A");
    expect(up.entry.outcome.applied[0]!.damage).toBe(100);

    const down = stateWithHit(65, {}, "GRAZE");
    openDispute(down.state, "dispute_karachi_graze", "faction_02", 0, 1, "lob_1");
    rule(down.state, "B");
    expect(down.entry.outcome.applied[0]!.damage).toBe(40);
  });

  it("carries a stood-by typo and nuclear winter into the next salvo", () => {
    const state = createInitialMatchState("TEST", "typo");
    const rng = createSeededRng("typo");
    startNewRound(state, rng);
    state.phase = "AUDIT";
    openDispute(state, "dispute_umbrella_typo", "faction_01", 0);
    rule(state, "B");
    state.phase = "AUDIT";
    openDispute(state, "dispute_snow_winter", "faction_01", 0);
    rule(state, "B");
    startNewRound(state, rng);
    expect(state.doubleYieldActive).toBe(true);
    expect(state.nuclearWinterRoundsLeft).toBe(2);
    resolveLobPhase(state, rng);
    expect(state.doubleYieldActive).toBe(false);
    expect(state.nuclearWinterRoundsLeft).toBe(1);
  });
});

describe("filing disputes", () => {
  it("only accepts complaints with grounds, spends filings, and never relitigates", () => {
    const { state, entry } = stateWithHit(80, { footFault: true });
    expect(claimDisputeFiling(state, "faction_03", "dispute_foot_fault").ok).toBe(false);
    expect(getFileableDisputes(state, "faction_02")[0]).toMatchObject({
      cardId: "dispute_foot_fault",
      against: "faction_01",
      damageAtStake: 80,
    });

    expect(claimDisputeFiling(state, "faction_02", "dispute_foot_fault", entry.id).ok).toBe(true);
    expect(state.factions.faction_02.disputeFilingsLeft).toBe(1);
    openDispute(state, "dispute_foot_fault", "faction_02", 0, 1, entry.id);
    rule(state, "B");
    expect(claimDisputeFiling(state, "faction_02", "dispute_foot_fault", entry.id).reason).toBe(
      "NO_GROUNDS",
    );
  });

  it("returns to diplomacy when that is where the dispute was filed", () => {
    const state = createInitialMatchState("TEST", "return");
    state.phase = "DIPLOMACY";
    openDispute(state, "dispute_snow_winter", "faction_01", 0);
    expect(state.disputeReturnPhase).toBe("DIPLOMACY");
  });

  it("makes a gift of balls buy a vote and a round of peace", () => {
    const { state, entry } = stateWithHit(80, { footFault: true });
    state.phase = "DIPLOMACY";
    expect(executeBallTrade(state, "faction_02", "faction_05", 3).ok).toBe(true);
    expect(state.factions.faction_05.owesFavorTo).toBe("faction_02");

    openDispute(state, "dispute_foot_fault", "faction_02", 0, 1, entry.id);
    for (let i = 0; i < 20; i += 1) {
      const vote = chooseBotDisputeVote(state, "faction_05", state.activeDispute!, createSeededRng(`v${i}`));
      expect(vote).toBe("A");
    }
  });
});

describe("faculty alert and foot faults", () => {
  it("never ends a match outright: the third strike starts the Meltdown", () => {
    const state = createInitialMatchState("TEST", "alert");
    startNewRound(state, createSeededRng("alert"));
    state.round = 4;
    state.wind = { x: 0, y: 0, z: 0 };
    state.activeHazardId = "hazard_faculty_footsteps";
    state.facultyAlert = 0;
    const drive = flatShot("faction_05", "faction_01", 0.24, 0.9);
    const drive2 = flatShot("faction_05", "faction_04", 0.12, 0.9);
    validateAndQueueLob(state, "faction_05", drive);
    validateAndQueueLob(state, "faction_05", drive2);
    const outcome = resolveLobPhase(state, createSeededRng("x"));
    expect(outcome.entries.filter((e) => e.result.bodyShot).length).toBeGreaterThan(0);
    expect(state.facultyAlert).toBeGreaterThanOrEqual(2);
    if (state.facultyAlert >= MAX_FACULTY_ALERT) expect(outcome.meltdownTriggered).toBe(true);
    expect(state.endingId).toBeNull();
  });

  it("flags full-power launches as foot faults for humans, never controlled ones", () => {
    const state = createInitialMatchState("TEST", "ff");
    startNewRound(state, createSeededRng("ff"));
    state.seats.faction_01.isBot = false;
    validateAndQueueLob(state, "faction_01", flatShot("faction_01", "faction_02", 0.8, FOOT_FAULT_POWER));
    validateAndQueueLob(state, "faction_01", flatShot("faction_01", "faction_02", 0.8, 0.8));
    const { entries } = resolveLobPhase(state, createSeededRng("ff2"));
    expect(entries.map((e) => e.outcome.footFault)).toEqual([true, false]);
  });
});

describe("meltdown", () => {
  it("does not let a fast ball skip over a player between ticks", () => {
    const state = createInitialMatchState("TEST", "sweep");
    initializeMeltdown(state, 0);
    const m = state.meltdown!;
    m.players.faction_01.x = 0;
    m.players.faction_01.z = 10;
    // Every start distance must connect, whatever the tick alignment
    for (let gap = 3; gap < 8; gap += 0.25) {
      m.players.faction_02.x = 0;
      m.players.faction_02.z = 10 - gap;
      m.players.faction_02.hitsTaken = 0;
      m.players.faction_02.safeUntil = 0;
      m.players.faction_01.cooldownUntil = 0;
      m.balls = [];
      applyMeltdownInput(state, "faction_01", 0, 0, [0, 1.1, 0], 1);
      for (let t = 1; t <= 10; t += 1) stepMeltdown(state, 1 + t, 0.1);
      expect(m.players.faction_02.hitsTaken).toBe(1);
    }
  });
});

describe("the salvo that ends it", () => {
  it("is flagged so the room can play it out before Meltdown", () => {
    const state = createInitialMatchState("SIM", "last-salvo");
    startNewRound(state, createSeededRng("a"));
    state.phase = "LOB_INPUT";
    state.globalTilt = 100;
    resolveLobPhase(state, createSeededRng("b"));
    expect(state.meltdownPending).toBe(true);
    initializeMeltdown(state, 0, 20_000);
    expect(state.meltdownPending).toBe(false);
  });
});

describe("whole matches", () => {
  function playMatch(seed: string): MatchState {
    const state = createInitialMatchState("SIM", seed);
    let call = 0;
    const rng = () => createSeededRng(`${seed}:${state.round}:${(call += 1)}`);
    let melted = false;
    while (state.round < state.maxRounds && !melted) {
      startNewRound(state, rng());
      state.phase = "DIPLOMACY";
      for (const fid of FACTION_IDS) {
        const d = chooseBotDiplomacyPerk(state, fid, rng());
        if (d.usePerk) activateFactionPerk(state, fid, d.targetId);
      }
      state.phase = "LOB_INPUT";
      const attention: BotAttention = {};
      for (const fid of FACTION_IDS) {
        for (const lob of chooseBotLobs(state, fid, rng(), attention)) {
          validateAndQueueLob(state, fid, lob);
        }
      }
      melted = resolveLobPhase(state, rng()).meltdownTriggered;
      state.phase = "SIMULATION_PLAYBACK";
      while (!melted && state.pendingDisputeQueue.length > 0) {
        const d = state.pendingDisputeQueue.shift()!;
        melted = openDispute(state, d.cardId, d.filedBy, 0, 1, d.referenceLobId).facultyRaid;
        if (melted) break;
        for (const fid of FACTION_IDS) {
          castDisputeVote(state, fid, chooseBotDisputeVote(state, fid, state.activeDispute!, rng()));
        }
        melted = resolveActiveDispute(state)!.meltdownTriggered;
      }
      const recap = buildRoundRecap(state);
      for (const fid of FACTION_IDS) {
        const f = state.factions[fid];
        expect(f.strategicScore).toBe(computeStrategicScore(f));
        expect(recap.scoreDelta[fid]).toBe(f.strategicScore - f.scoreAtRoundStart);
      }
      for (const t of state.targets) {
        expect(t.hp).toBeGreaterThanOrEqual(0);
        expect(t.hp).toBeLessThanOrEqual(t.maxHp);
        expect(t.intact).toBe(t.hp > 0);
      }
    }
    if (melted) {
      initializeMeltdown(state, 0);
      let now = 0;
      let over = false;
      while (!over) {
        now += 100;
        for (const role of [...FACTION_IDS, "GAMESTAT"] as const) {
          const i = computeBotMeltdownInput(state, role, rng());
          applyMeltdownInput(state, role, i.moveX, i.moveZ, i.throwAt, now);
        }
        over = stepMeltdown(state, now, 0.1);
      }
      expect(state.meltdown!.players.GAMESTAT.hitsLanded).toBe(0);
      expect(MELTDOWN.HITS_TO_ELIMINATE).toBe(3);
    }
    evaluateMatchEnding(state);
    return state;
  }

  it("always crown a winner, stay in range, and replay identically from a seed", () => {
    const played = Array.from({ length: 25 }, (_, i) => playMatch(`fair-${i}`));
    for (const s of played) {
      expect(s.winnerFactionId).not.toBeNull();
      const best = Math.max(...Object.values(s.finalScores!));
      expect(s.finalScores![s.winnerFactionId!]).toBe(best);
    }
    // Nobody is knocked out of a match before it has started
    const avgRounds = played.reduce((n, s) => n + s.round, 0) / played.length;
    expect(avgRounds).toBeGreaterThan(5.5);
    expect(JSON.stringify(playMatch("fair-0"))).toBe(JSON.stringify(played[0]));
  });
});
