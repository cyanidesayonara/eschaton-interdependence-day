import { describe, expect, it } from "vitest";
import { createSeededRng } from "../data/courtLayout";
import { chooseBotLobs } from "./bots";
import {
  activateFactionPerk,
  castDisputeVote,
  createInitialMatchState,
  openDispute,
  resolveActiveDispute,
  sanitizePublicState,
  startNewRound,
  validateAndQueueLob,
} from "./rules";

describe("Match Rules & Faction Mechanics", () => {
  it("enforces Turn Launch Caps and hides REDCHI queued count in public state", () => {
    const state = createInitialMatchState("TEST", "seed-1");
    const rng = createSeededRng("seed-1");
    startNewRound(state, rng);
    state.phase = "LOB_INPUT";

    const botLobs = chooseBotLobs(state, "faction_03", rng);
    expect(botLobs.length).toBeGreaterThan(0);
    for (const lob of botLobs) {
      expect(validateAndQueueLob(state, "faction_03", lob).ok).toBe(true);
    }

    const viewAsAmnat = sanitizePublicState(state, "faction_01");
    const viewAsRedchi = sanitizePublicState(state, "faction_03");
    expect(viewAsAmnat.queuedLobCounts.faction_03).toBeNull();
    expect(viewAsRedchi.queuedLobCounts.faction_03).toBeGreaterThan(0);
  });

  it("applies INDPAK Map-Territory Blindness and REDCHI -1 dispute vote penalty", () => {
    const state = createInitialMatchState("TEST", "seed-2");
    openDispute(state, "dispute_snow_winter", "faction_04", 1000);
    expect(state.factions.faction_01.tilt).toBe(10);
    expect(state.factions.faction_02.tilt).toBe(13); // SOVWAR +25%

    // Only REDCHI votes B -> weight 0 -> Ruling A wins tie
    castDisputeVote(state, "faction_03", "B");
    const res = resolveActiveDispute(state);
    expect(res?.ruling).toBe("A");
  });

  it("activates AMNAT Bilateral Ceasefire and raises the White Beanie", () => {
    const state = createInitialMatchState("TEST", "seed-3");
    state.factions.faction_01.tilt = 40;
    const res = activateFactionPerk(state, "faction_01", "faction_02");
    expect(res.ok).toBe(true);
    expect(state.whiteBeanieActive).toBe(true);
    expect(state.factions.faction_01.tilt).toBe(25);
  });

  it("executes diplomacy ball transfers and crowns meltdown_survivor when faculty has not arrived", async () => {
    const {
      computeDeLintDistance,
      evaluateMatchEnding,
      executeBallTrade,
      initializeMeltdown,
    } = await import("./rules");
    const state = createInitialMatchState("TEST", "seed-4");
    state.phase = "DIPLOMACY";
    state.factions.faction_02.tilt = 20;

    const trade = executeBallTrade(state, "faction_01", "faction_02", 4);
    expect(trade.ok).toBe(true);
    expect(trade.amount).toBe(4);
    expect(state.factions.faction_01.ballsRemaining).toBe(76);
    expect(state.factions.faction_02.ballsRemaining).toBe(84);
    expect(state.factions.faction_02.tilt).toBe(12);

    initializeMeltdown(state, 1000, 20000);
    state.meltdown!.deLintDistance = computeDeLintDistance(state, 21000);
    expect(state.meltdown!.deLintDistance).toBe(15);
    state.meltdown!.players.faction_03.hitsTaken = 0;
    for (const fid of ["faction_01", "faction_02", "faction_04", "faction_05", "faction_06"] as const) {
      state.meltdown!.players[fid].hitsTaken = 2;
    }
    const ending = evaluateMatchEnding(state, false);
    expect(ending.endingId).toBe("meltdown_survivor");
    expect(ending.winnerFactionId).toBe("faction_03");
  });
});
