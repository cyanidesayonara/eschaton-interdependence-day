// apps/client/src/net/LocalRoom.ts

import { COURT_BOUNDS, createSeededRng } from "@shared/data/courtLayout";
import {
  type MatchStatsTracker,
  createMatchStatsTracker,
} from "@shared/engine/awards";
import {
  chooseBotDiplomacyPerk,
  chooseBotDisputeVote,
  chooseBotLobs,
  computeBotMeltdownInput,
} from "@shared/engine/bots";
import {
  activateFactionPerk,
  castDisputeVote,
  computeDeLintDistance,
  createInitialMatchState,
  evaluateMatchEnding,
  executeBallTrade,
  initializeMeltdown,
  openDispute,
  resolveActiveDispute,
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
  SIMULATION_PLAYBACK: 6_500,
  DISPUTE: 18_000,
  AUDIT: 4_500,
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
      this.finishMatch(false);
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
    for (const fid of FACTION_IDS) {
      if (!this.state.seats[fid].isBot) continue;
      const botLobs = chooseBotLobs(this.state, fid, rng);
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

    if (outcome.facultyShutdownTriggered) {
      this.finishMatch(true);
      return;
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

    if (outcome.meltdownTriggered) {
      this.clearTimers();
      this.phaseTimerId = window.setTimeout(() => {
        this.enterMeltdown();
      }, 2400);
      return;
    }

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

    const { facultyShutdown } = openDispute(
      this.state,
      cardId,
      filedBy,
      now,
      SOLO_PHASE_DURATIONS.DISPUTE,
      referenceLobId,
    );
    if (facultyShutdown) {
      this.finishMatch(true);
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
    this.schedulePhase("AUDIT", SOLO_PHASE_DURATIONS.AUDIT);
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

  private applyMeltdownInput(
    roleId: SeatRoleId,
    moveX: number,
    moveZ: number,
    throwAt?: [number, number, number],
  ): void {
    const m = this.state.meltdown;
    if (!m) return;
    const p = m.players[roleId];
    if (p.eliminated) return;

    const mag = Math.hypot(moveX, moveZ);
    const nx = mag > 1 ? moveX / mag : moveX;
    const nz = mag > 1 ? moveZ / mag : moveZ;
    p.vx = nx * 7.2;
    p.vz = nz * 7.2;

    const now = Date.now();
    if (throwAt && roleId !== "GAMESTAT" && now >= p.cooldownUntil) {
      p.cooldownUntil = now + 550;
      const dx = throwAt[0] - p.x;
      const dz = throwAt[2] - p.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = 18.0;
      m.balls.push({
        id: `mb_${now}_${Math.random().toString(36).slice(2, 5)}`,
        ownerRoleId: roleId,
        x: p.x,
        y: 1.3,
        z: p.z,
        vx: (dx / dist) * speed,
        vy: 3.1,
        vz: (dz / dist) * speed,
      });
    }
  }

  private stepMeltdown(): void {
    const m = this.state.meltdown;
    if (!m) return;
    const now = Date.now();
    const dt = SOLO_PHASE_DURATIONS.MELTDOWN_TICK / 1000;
    const rng = this.nextRng();

    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      if (this.state.seats[roleId].isBot) {
        const input = computeBotMeltdownInput(this.state, roleId, rng);
        this.applyMeltdownInput(roleId, input.moveX, input.moveZ, input.throwAt);
      }
    }

    const positions = {} as Record<SeatRoleId, [number, number, boolean]>;
    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      const p = m.players[roleId];
      if (!p.eliminated) {
        p.x = Math.max(
          COURT_BOUNDS.MIN_X + 1,
          Math.min(COURT_BOUNDS.MAX_X - 1, p.x + p.vx * dt),
        );
        p.z = Math.max(
          COURT_BOUNDS.MIN_Z + 1,
          Math.min(COURT_BOUNDS.MAX_Z - 1, p.z + p.vz * dt),
        );
      }
      positions[roleId] = [
        Number(p.x.toFixed(2)),
        Number(p.z.toFixed(2)),
        p.eliminated,
      ];
    }

    const remainingBalls: typeof m.balls = [];
    for (const b of m.balls) {
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.y <= 0.05) continue;

      let hit = false;
      for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
        if (roleId === b.ownerRoleId) continue;
        const p = m.players[roleId];
        if (p.eliminated) continue;
        if (Math.hypot(b.x - p.x, b.z - p.z) <= 0.72) {
          p.hitsTaken += 1;
          if (p.hitsTaken >= 3) p.eliminated = true;
          hit = true;
          break;
        }
      }
      if (!hit) remainingBalls.push(b);
    }
    m.balls = remainingBalls;

    m.deLintDistance = computeDeLintDistance(this.state, now);

    this.emit({
      type: "MELTDOWN_TICK",
      positions,
      balls: m.balls,
      deLintDistance: m.deLintDistance,
    });

    const activeFactions = FACTION_IDS.filter(
      (fid) => !m.players[fid].eliminated,
    );
    if (now >= m.endsAt || activeFactions.length <= 1 || m.deLintDistance <= 0) {
      this.finishMatch(false);
    }
  }

  private finishMatch(forcedFacultyShutdown: boolean): void {
    this.clearTimers();
    const { endingId, winnerFactionId } = evaluateMatchEnding(
      this.state,
      forcedFacultyShutdown,
    );
    this.state.phase = "POST_MATCH";
    this.state.phaseEndsAt = 0;

    this.emit({
      type: "MATCH_ENDED",
      endingId,
      winnerFactionId,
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
              ? "HOTLINE STATIC: [SIGNAL SCRAMBLED]"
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
          this.enterDispute(msg.cardId, role, msg.referenceLobId);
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
          this.applyMeltdownInput(role, msg.moveX, msg.moveZ, msg.throwAt);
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
