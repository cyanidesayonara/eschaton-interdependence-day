// apps/client/src/net/LocalRoom.ts

import { createSeededRng } from "@shared/data/courtLayout";
import {
  type MatchStatsTracker,
  createMatchStatsTracker,
} from "@shared/engine/awards";
import {
  type BotAttention,
  chooseBotDiplomacyPerk,
  chooseBotDisputeVote,
  chooseBotLobs,
  computeBotMeltdownInput,
} from "@shared/engine/bots";
import {
  castDisputeVote,
  claimDisputeFiling,
  openDispute,
  resolveActiveDispute,
} from "@shared/engine/disputes";
import {
  applyMeltdownInput,
  evaluateMatchEnding,
  getMeltdownPositions,
  initializeMeltdown,
  stepMeltdown,
} from "@shared/engine/meltdown";
import {
  activateFactionPerk,
  createInitialMatchState,
  executeBallTrade,
  resolveLobPhase,
  sanitizePublicState,
  startNewRound,
  validateAndQueueLob,
} from "@shared/engine/rules";
import type { ClientMessage, ServerMessage } from "@shared/types/messages";
import type {
  MatchState,
  PublicMatchState,
  SeatRoleId,
} from "@shared/types/state";
import {
  FACTION_IDS,
  type DisputeId,
  type FactionId,
  type ThemeConfig,
} from "@shared/types/theme";
import type { MatchTransport, ServerMessageListener } from "./MatchTransport";

const SOLO_PHASE_DURATIONS = {
  BRIEFING: 4_500,
  DIPLOMACY: 20_000,
  LOB_INPUT: 45_000,
  SIMULATION_PLAYBACK: 9_000,
  DISPUTE: 18_000,
  AUDIT: 30_000, // a recap to read; Next Phase skips it
  MELTDOWN: 20_000,
  MELTDOWN_TICK: 100,
} as const;

/**
 * Fully offline Solo / Daily Seeded Skirmish room running the exact same
 * @eschaton/shared deterministic engine as apps/server/src/EschatonRoom.ts.
 */
export class LocalRoom implements MatchTransport {
  public readonly mode = "LOCAL" as const;
  public readonly sessionId = "local_solo_player";

  private state: MatchState;
  private yourRole: SeatRoleId;
  private listeners = new Set<ServerMessageListener>();
  private stats: MatchStatsTracker = createMatchStatsTracker();
  private phaseTimerId: number | null = null;
  private meltdownIntervalId: number | null = null;
  private rngCounter = 0;

  constructor(
    roomCode: string,
    seed: string,
    playerRole: SeatRoleId,
    playerName: string,
    theme: ThemeConfig,
  ) {
    this.state = createInitialMatchState(roomCode, seed, theme);
    this.state.hostSessionId = this.sessionId;
    this.yourRole = playerRole;

    this.state.seats[playerRole] = {
      roleId: playerRole,
      isBot: false,
      playerId: "local_human",
      sessionId: this.sessionId,
      displayName: playerName.trim() || "You",
      connected: true,
      ready: true,
    };
  }

  public startImmediately(): void {
    this.emitSnapshot();
    this.beginNextRound();
  }

  private nextRng(): () => number {
    this.rngCounter += 1;
    return createSeededRng(`${this.state.seed}:${this.state.round}:${this.rngCounter}`);
  }

  private emit(msg: ServerMessage): void {
    for (const listener of this.listeners) {
      listener(msg);
    }
  }

  private emitSnapshot(): void {
    this.emit({
      type: "STATE_SNAPSHOT",
      state: sanitizePublicState(this.state, this.yourRole),
      yourRole: this.yourRole,
      isHost: true,
    });
  }

  private clearTimers(): void {
    if (this.phaseTimerId !== null) {
      window.clearTimeout(this.phaseTimerId);
      this.phaseTimerId = null;
    }
    if (this.meltdownIntervalId !== null) {
      window.clearInterval(this.meltdownIntervalId);
      this.meltdownIntervalId = null;
    }
  }

  private schedulePhase(phase: MatchState["phase"], durationMs: number): void {
    this.clearTimers();
    const endsAt = Date.now() + durationMs;
    this.state.phase = phase;
    this.state.phaseEndsAt = endsAt;

    this.emit({
      type: "PHASE_CHANGED",
      phase,
      round: this.state.round,
      endsAt,
      hazardId: this.state.activeHazardId,
      bulletinId: this.state.activeBulletinId,
    });
    this.emitSnapshot();

    this.phaseTimerId = window.setTimeout(() => {
      this.phaseTimerId = null;
      this.advancePhase();
    }, durationMs);
  }

  public skipPhase(): void {
    if (this.state.phase === "MELTDOWN" || this.state.phase === "POST_MATCH") {
      return;
    }
    this.clearTimers();
    this.advancePhase();
  }

  private beginNextRound(): void {
    if (this.state.round >= this.state.maxRounds) {
      this.finishMatch();
      return;
    }
    startNewRound(this.state, this.nextRng());
    this.emit({
      type: "CHARACTER_BARK",
      speakerRole: "GAMESTAT",
      mood: "ANXIOUS",
      eventKey: "round_open",
    });
    this.schedulePhase("BRIEFING", SOLO_PHASE_DURATIONS.BRIEFING);
  }

  private advancePhase(): void {
    switch (this.state.phase) {
      case "BRIEFING":
        this.runBotDiplomacy();
        this.schedulePhase("DIPLOMACY", SOLO_PHASE_DURATIONS.DIPLOMACY);
        break;
      case "DIPLOMACY":
        this.schedulePhase("LOB_INPUT", SOLO_PHASE_DURATIONS.LOB_INPUT);
        break;
      case "LOB_INPUT":
        this.executeSimulation();
        break;
      case "SIMULATION_PLAYBACK": {
        if (this.state.meltdownPending) {
          this.enterMeltdown();
          break;
        }
        const nextDispute = this.state.pendingDisputeQueue.shift();
        if (nextDispute) {
          this.enterDispute(
            nextDispute.cardId,
            nextDispute.filedBy,
            nextDispute.referenceLobId,
          );
        } else {
          this.schedulePhase("AUDIT", SOLO_PHASE_DURATIONS.AUDIT);
        }
        break;
      }
      case "DISPUTE":
        this.finishDispute();
        break;
      case "AUDIT":
        this.beginNextRound();
        break;
      default:
        break;
    }
  }

  private runBotDiplomacy(): void {
    const rng = this.nextRng();
    for (const fid of FACTION_IDS) {
      if (!this.state.seats[fid].isBot) continue;
      const decision = chooseBotDiplomacyPerk(this.state, fid, rng);
      if (decision.usePerk) {
        const res = activateFactionPerk(this.state, fid, decision.targetId);
        if (res.ok) {
          this.emit({
            type: "CHARACTER_BARK",
            speakerRole: fid,
            mood: this.state.factions[fid].mood,
            eventKey: "perk_used",
          });
        }
      }
    }
  }

  private executeSimulation(): void {
    const rng = this.nextRng();
    const attention: BotAttention = {};
    for (const fid of FACTION_IDS) {
      if (!this.state.seats[fid].isBot) continue;
      const botLobs = chooseBotLobs(this.state, fid, rng, attention);
      for (const lob of botLobs) {
        validateAndQueueLob(this.state, fid, lob);
      }
    }

    const outcome = resolveLobPhase(this.state, this.nextRng());
    for (const entry of outcome.entries) {
      this.stats.totalBallsLaunched += 1;
      if (entry.result.bodyShot) {
        this.stats.bodyShotsLandedBy[entry.factionId] =
          (this.stats.bodyShotsLandedBy[entry.factionId] ?? 0) + 1;
      }
    }

    const focusLob =
      outcome.entries.find((e) => e.result.bodyShot !== null) ??
      outcome.entries.find((e) => e.factionId === this.yourRole) ??
      outcome.entries[0];

    this.emit({
      type: "LOB_RESOLUTION",
      entries: outcome.entries,
      cameraCue: {
        type: focusLob ? "BALL_TRACKER" : "TACTICAL_OVERVIEW",
        focusLobId: focusLob?.id,
        durationMs: SOLO_PHASE_DURATIONS.SIMULATION_PLAYBACK,
      },
    });

    this.schedulePhase(
      "SIMULATION_PLAYBACK",
      SOLO_PHASE_DURATIONS.SIMULATION_PLAYBACK,
    );
  }

  private enterDispute(
    cardId: DisputeId,
    filedBy: FactionId,
    referenceLobId?: string,
  ): void {
    const now = Date.now();
    this.stats.disputesFiledBy[filedBy] =
      (this.stats.disputesFiledBy[filedBy] ?? 0) + 1;

    const { facultyRaid } = openDispute(
      this.state,
      cardId,
      filedBy,
      now,
      SOLO_PHASE_DURATIONS.DISPUTE,
      referenceLobId,
    );
    if (facultyRaid) {
      this.state.activeDispute = null;
      this.enterMeltdown();
      return;
    }

    const rng = this.nextRng();
    if (this.state.activeDispute) {
      for (const fid of FACTION_IDS) {
        if (!this.state.seats[fid].isBot) continue;
        const vote = chooseBotDisputeVote(
          this.state,
          fid,
          this.state.activeDispute,
          rng,
        );
        castDisputeVote(this.state, fid, vote);
      }
    }

    this.emit({
      type: "CHARACTER_BARK",
      speakerRole: filedBy,
      mood: "INDIGNANT",
      eventKey: "dispute_filed",
    });
    this.emit({
      type: "DISPUTE_OPENED",
      cardId,
      filedBy,
      endsAt: now + SOLO_PHASE_DURATIONS.DISPUTE,
    });
    this.schedulePhase("DISPUTE", SOLO_PHASE_DURATIONS.DISPUTE);
  }

  private finishDispute(): void {
    const res = resolveActiveDispute(this.state);
    if (res) {
      if (res.cardId === "dispute_snow_winter" && res.ruling === "B") {
        this.stats.nuclearWinterRuled = true;
      }
      this.emit({
        type: "DISPUTE_RESOLVED",
        cardId: res.cardId,
        ruling: res.ruling,
        tiltDeltas: res.tiltDeltas,
        globalTiltDelta: res.globalTiltDelta,
      });
      if (res.meltdownTriggered) {
        this.enterMeltdown();
        return;
      }
    }

    const nextPending = this.state.pendingDisputeQueue.shift();
    if (nextPending) {
      this.enterDispute(
        nextPending.cardId,
        nextPending.filedBy,
        nextPending.referenceLobId,
      );
      return;
    }
    if (this.state.disputeReturnPhase === "DIPLOMACY") {
      this.schedulePhase("DIPLOMACY", SOLO_PHASE_DURATIONS.DIPLOMACY);
    } else {
      this.schedulePhase("AUDIT", SOLO_PHASE_DURATIONS.AUDIT);
    }
  }

  private enterMeltdown(): void {
    this.clearTimers();
    this.stats.meltdownOccurred = true;
    const now = Date.now();
    initializeMeltdown(this.state, now, SOLO_PHASE_DURATIONS.MELTDOWN);

    this.emit({
      type: "CHARACTER_BARK",
      speakerRole: "GAMESTAT",
      mood: "UNHINGED",
      eventKey: "meltdown_panic",
    });
    this.emit({
      type: "PHASE_CHANGED",
      phase: "MELTDOWN",
      round: this.state.round,
      endsAt: this.state.phaseEndsAt,
      hazardId: this.state.activeHazardId,
      bulletinId: this.state.activeBulletinId,
    });
    this.emitSnapshot();

    this.meltdownIntervalId = window.setInterval(() => {
      this.stepMeltdown();
    }, SOLO_PHASE_DURATIONS.MELTDOWN_TICK);
  }

  private stepMeltdown(): void {
    const m = this.state.meltdown;
    if (!m) return;
    const now = Date.now();
    const rng = this.nextRng();

    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      if (this.state.seats[roleId].isBot) {
        const input = computeBotMeltdownInput(this.state, roleId, rng);
        applyMeltdownInput(this.state, roleId, input.moveX, input.moveZ, input.throwAt, now);
      }
    }

    const finished = stepMeltdown(this.state, now, SOLO_PHASE_DURATIONS.MELTDOWN_TICK / 1000);
    this.emit({
      type: "MELTDOWN_TICK",
      positions: getMeltdownPositions(this.state),
      balls: m.balls,
      deLintDistance: m.deLintDistance,
    });
    if (finished) this.finishMatch();
  }

  private finishMatch(): void {
    this.clearTimers();
    const { endingId, winnerFactionId } = evaluateMatchEnding(this.state);
    this.state.phase = "POST_MATCH";
    this.state.phaseEndsAt = 0;

    this.emit({
      type: "MATCH_ENDED",
      endingId,
      winnerFactionId,
      finalScores: this.state.finalScores,
    });
    this.emitSnapshot();
  }

  public send(msg: ClientMessage): void {
    const role = this.yourRole;
    switch (msg.type) {
      case "DIPLOMACY_ACTION":
        if (msg.action === "CHAT" && msg.text) {
          const isScrambled =
            this.state.commsScrambledBetweenSuperpowers &&
            ((role === "faction_01" && msg.targetId === "faction_02") ||
              (role === "faction_02" && msg.targetId === "faction_01"));
          const entry = {
            id: `chat_${Date.now()}`,
            timestamp: Date.now(),
            senderRole: role,
            recipientRole: msg.targetId ?? ("ALL" as const),
            text: isScrambled
              ? "[SCRAMBLED]"
              : msg.text.trim().slice(0, 200),
            scrambled: isScrambled,
          };
          if (role !== "GAMESTAT") {
            this.stats.chatMessagesSentBy[role] =
              (this.stats.chatMessagesSentBy[role] ?? 0) + 1;
          }
          this.state.chatLog = [...this.state.chatLog.slice(-49), entry];
          this.emit({ type: "CHAT_MESSAGE", entry });
          this.emitSnapshot();
          return;
        }
        if (msg.action === "TRADE_BALLS" && role !== "GAMESTAT" && msg.targetId) {
          const res = executeBallTrade(
            this.state,
            role,
            msg.targetId,
            msg.ballAmount ?? 3,
          );
          if (!res.ok) {
            this.emit({
              type: "ERROR",
              code: "TRADE_FAILED",
              message: res.reason ?? "Cannot transfer balls right now.",
            });
            return;
          }
          const entry = {
            id: `trade_${Date.now()}`,
            timestamp: Date.now(),
            senderRole: role,
            recipientRole: msg.targetId,
            text: `[BALL TRANSFER] +${res.amount}`,
          };
          this.state.chatLog = [...this.state.chatLog.slice(-49), entry];
          this.emit({ type: "CHAT_MESSAGE", entry });
          this.emitSnapshot();
        }
        return;

      case "USE_PERK":
        if (role === "GAMESTAT") return;
        {
          const res = activateFactionPerk(this.state, role, msg.targetId);
          if (!res.ok) {
            this.emit({
              type: "ERROR",
              code: "PERK_FAILED",
              message: res.reason ?? "Cannot use perk right now.",
            });
            return;
          }
          this.emit({
            type: "CHARACTER_BARK",
            speakerRole: role,
            mood: this.state.factions[role].mood,
            eventKey: "perk_used",
          });
          this.emitSnapshot();
        }
        return;

      case "QUEUE_LOB":
        if (role === "GAMESTAT" || this.state.phase !== "LOB_INPUT") return;
        {
          const res = validateAndQueueLob(this.state, role, msg.lob);
          if (!res.ok) {
            this.emit({
              type: "ERROR",
              code: "INVALID_LOB",
              message: res.reason ?? "Cannot queue lob.",
            });
            return;
          }
          this.emitSnapshot();
        }
        return;

      case "CLEAR_QUEUED_LOBS":
        if (role === "GAMESTAT" || this.state.phase !== "LOB_INPUT") return;
        this.state.queuedLobs = this.state.queuedLobs.filter(
          (l) => l.factionId !== role,
        );
        this.state.factions[role].ballsQueuedThisRound = 0;
        this.emitSnapshot();
        return;

      case "FILE_DISPUTE":
        if (role === "GAMESTAT") return;
        if (this.state.phase === "DIPLOMACY" || this.state.phase === "AUDIT") {
          const claim = claimDisputeFiling(this.state, role, msg.cardId, msg.referenceLobId);
          if (!claim.ok) {
            this.emit({ type: "ERROR", code: claim.reason ?? "NO_GROUNDS", message: "" });
            return;
          }
          this.enterDispute(msg.cardId, role, claim.option?.referenceLobId);
        }
        return;

      case "CAST_DISPUTE_VOTE":
        if (this.state.phase !== "DISPUTE") return;
        castDisputeVote(this.state, role, msg.ruling);
        // In solo play, conclude immediately once the human casts their vote!
        this.clearTimers();
        this.finishDispute();
        return;

      case "GAMESTAT_TOGGLE_WHITE_BEANIE":
        if (role !== "GAMESTAT") return;
        this.state.whiteBeanieActive = msg.active;
        this.emitSnapshot();
        return;

      case "BREAK_MAGIC_CIRCLE":
        if (this.state.phase !== "MELTDOWN" && this.state.phase !== "POST_MATCH") {
          this.state.globalTilt = 100;
          this.enterMeltdown();
        }
        return;

      case "MELTDOWN_INPUT":
        if (this.state.phase === "MELTDOWN") {
          applyMeltdownInput(this.state, role, msg.moveX, msg.moveZ, msg.throwAt, Date.now());
        }
        return;

      default:
        return;
    }
  }

  public onMessage(listener: ServerMessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getLatestState(): PublicMatchState | null {
    return sanitizePublicState(this.state, this.yourRole);
  }

  public getYourRole(): SeatRoleId | null {
    return this.yourRole;
  }

  public getIsHost(): boolean {
    return true;
  }

  public getStats(): MatchStatsTracker {
    return this.stats;
  }

  public disconnect(): void {
    this.clearTimers();
    this.listeners.clear();
  }
}
