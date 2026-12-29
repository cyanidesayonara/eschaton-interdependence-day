// apps/server/src/EschatonRoom.ts

import {
  COURT_BOUNDS,
  FACTION_IDS,
  type ClientMessage,
  type FactionId,
  type MatchState,
  type SeatRoleId,
  type ServerMessage,
  activateFactionPerk,
  castDisputeVote,
  chooseBotDiplomacyPerk,
  chooseBotDisputeVote,
  chooseBotLobs,
  computeBotMeltdownInput,
  computeDeLintDistance,
  createInitialMatchState,
  createSeededRng,
  evaluateMatchEnding,
  executeBallTrade,
  initializeMeltdown,
  openDispute,
  resolveActiveDispute,
  resolveLobPhase,
  sanitizePublicState,
  startNewRound,
  validateAndQueueLob,
} from "@eschaton/shared";
import { type Connection, Server, type WSMessage } from "partyserver";

interface ConnectionMeta {
  sessionId: string;
  playerName: string;
  roleId: SeatRoleId | null;
}

const PHASE_DURATIONS_MS = {
  BRIEFING: 12_000,
  DIPLOMACY: 40_000,
  LOB_INPUT: 30_000,
  SIMULATION_PLAYBACK: 10_000,
  DISPUTE: 15_000,
  AUDIT: 8_000,
  MELTDOWN: 20_000,
  MELTDOWN_TICK: 100, // 10 Hz real-time meltdown physics tick
} as const;

const STORAGE_KEY = "match_state_v1";

/**
 * Authoritative PartyServer Durable Object hosting one 4-letter Eschaton room.
 * Supports up to 7 humans (6 factions + playable GAMESTAT), seamless AI bot
 * backfill, session reconnection, and phase progression via Durable Object alarms.
 */
export class EschatonRoom extends Server {
  static options = { hibernate: true };

  private state: MatchState | null = null;
  private rngCallCount = 0;

  private safeRoomName(): string | null {
    try {
      const raw = this.name;
      return raw ? raw.toUpperCase().slice(0, 6) : null;
    } catch {
      return null;
    }
  }

  async onStart(): Promise<void> {
    const saved = await this.ctx.storage.get<MatchState>(STORAGE_KEY);
    if (saved) {
      this.state = saved;
      if (!this.safeRoomName() && saved.roomCode) {
        try {
          await this.setName(saved.roomCode);
        } catch {
          // Ignore if already set
        }
      }
    }
  }

  private getState(): MatchState {
    const roomName = this.safeRoomName();
    if (!this.state) {
      const code = roomName ?? "ETA1";
      this.state = createInitialMatchState(code, `${code}-${Date.now()}`);
    } else if (
      roomName &&
      this.state.roomCode !== roomName &&
      this.state.phase === "LOBBY" &&
      this.state.round === 0
    ) {
      this.state.roomCode = roomName;
      this.state.seed = `${roomName}-${Date.now()}`;
    }
    return this.state;
  }

  private nextRng(): () => number {
    const s = this.getState();
    this.rngCallCount += 1;
    return createSeededRng(`${s.seed}:${s.round}:${this.rngCallCount}`);
  }

  private async persist(): Promise<void> {
    if (this.state) {
      await this.ctx.storage.put(STORAGE_KEY, this.state);
    }
  }

  private sendTo(conn: Connection, msg: ServerMessage): void {
    conn.send(JSON.stringify(msg));
  }

  private broadcastAll(msg: ServerMessage): void {
    this.broadcast(JSON.stringify(msg));
  }

  private broadcastSnapshots(): void {
    const state = this.getState();
    for (const conn of this.getConnections()) {
      const meta = (conn.state as ConnectionMeta | null) ?? null;
      const role = meta?.roleId ?? null;
      this.sendTo(conn, {
        type: "STATE_SNAPSHOT",
        state: sanitizePublicState(state, role),
        yourRole: role,
        isHost: meta !== null && meta.sessionId === state.hostSessionId,
      });
    }
  }

  async onConnect(conn: Connection): Promise<void> {
    const state = this.getState();
    await this.persist();
    this.sendTo(conn, {
      type: "STATE_SNAPSHOT",
      state: sanitizePublicState(state, null),
      yourRole: null,
      isHost: false,
    });
  }

  async onClose(conn: Connection): Promise<void> {
    const state = this.getState();
    const meta = (conn.state as ConnectionMeta | null) ?? null;
    if (!meta || !meta.roleId) return;

    const seat = state.seats[meta.roleId];
    if (seat.sessionId === meta.sessionId) {
      seat.connected = false;
      // Mid-match disconnect: AI bot temporarily takes over until session reconnects
      if (state.phase !== "LOBBY" && state.phase !== "POST_MATCH") {
        seat.isBot = true;
      }
      await this.persist();
      this.broadcastSnapshots();
    }
  }

  async onMessage(conn: Connection, raw: WSMessage): Promise<void> {
    if (typeof raw !== "string") return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.sendTo(conn, { type: "ERROR", code: "BAD_JSON", message: "Invalid JSON payload." });
      return;
    }

    const state = this.getState();
    const meta = (conn.state as ConnectionMeta | null) ?? null;

    switch (msg.type) {
      case "JOIN_ROOM":
        await this.handleJoin(conn, msg.playerName, msg.sessionId);
        return;

      case "SELECT_ROLE":
        if (!meta) return;
        await this.handleSelectRole(conn, meta, msg.roleId);
        return;

      case "SET_READY":
        if (!meta?.roleId || state.phase !== "LOBBY") return;
        state.seats[meta.roleId].ready = msg.ready;
        await this.persist();
        this.broadcastSnapshots();
        return;

      case "START_MATCH":
        if (!meta || meta.sessionId !== state.hostSessionId || state.phase !== "LOBBY") {
          this.sendTo(conn, {
            type: "ERROR",
            code: "NOT_HOST",
            message: "Only the room host can start the match from the lobby.",
          });
          return;
        }
        await this.handleStartMatch(msg.seed, msg.botFill);
        return;

      case "DIPLOMACY_ACTION":
        if (!meta?.roleId) return;
        await this.handleDiplomacy(meta.roleId, msg);
        return;

      case "USE_PERK":
        if (!meta?.roleId || meta.roleId === "GAMESTAT") return;
        if (state.phase !== "DIPLOMACY" && state.phase !== "LOB_INPUT") return;
        {
          const res = activateFactionPerk(state, meta.roleId, msg.targetId);
          if (!res.ok) {
            this.sendTo(conn, {
              type: "ERROR",
              code: "PERK_FAILED",
              message: res.reason ?? "Cannot activate perk.",
            });
            return;
          }
          this.broadcastAll({
            type: "CHARACTER_BARK",
            speakerRole: meta.roleId,
            mood: state.factions[meta.roleId].mood,
            eventKey: "perk_used",
          });
          await this.persist();
          this.broadcastSnapshots();
        }
        return;

      case "QUEUE_LOB":
        if (!meta?.roleId || meta.roleId === "GAMESTAT" || state.phase !== "LOB_INPUT") return;
        {
          const res = validateAndQueueLob(state, meta.roleId, msg.lob);
          if (!res.ok) {
            this.sendTo(conn, {
              type: "ERROR",
              code: "INVALID_LOB",
              message: res.reason ?? "Invalid lob command.",
            });
            return;
          }
          await this.persist();
          this.broadcastSnapshots();
        }
        return;

      case "CLEAR_QUEUED_LOBS":
        if (!meta?.roleId || meta.roleId === "GAMESTAT" || state.phase !== "LOB_INPUT") return;
        state.queuedLobs = state.queuedLobs.filter((l) => l.factionId !== meta.roleId);
        state.factions[meta.roleId].ballsQueuedThisRound = 0;
        await this.persist();
        this.broadcastSnapshots();
        return;

      case "FILE_DISPUTE":
        if (!meta?.roleId || meta.roleId === "GAMESTAT") return;
        if (state.phase !== "DIPLOMACY" && state.phase !== "AUDIT") return;
        await this.enterDisputePhase(msg.cardId, meta.roleId, msg.referenceLobId);
        return;

      case "CAST_DISPUTE_VOTE":
        if (!meta?.roleId || state.phase !== "DISPUTE") return;
        castDisputeVote(state, meta.roleId, msg.ruling);
        await this.persist();
        // If human GAMESTAT ruled, immediately conclude the courtroom scrum
        if (meta.roleId === "GAMESTAT") {
          await this.finishDisputePhase();
        } else {
          this.broadcastSnapshots();
        }
        return;

      case "GAMESTAT_TOGGLE_WHITE_BEANIE":
        if (meta?.roleId !== "GAMESTAT") return;
        state.whiteBeanieActive = msg.active;
        this.broadcastAll({
          type: "CHARACTER_BARK",
          speakerRole: "GAMESTAT",
          mood: "ANXIOUS",
          eventKey: "white_beanie_on",
        });
        await this.persist();
        this.broadcastSnapshots();
        return;

      case "BREAK_MAGIC_CIRCLE":
        if (!meta?.roleId || state.phase === "LOBBY" || state.phase === "MELTDOWN" || state.phase === "POST_MATCH") {
          return;
        }
        state.globalTilt = 100;
        await this.enterMeltdownPhase();
        return;

      case "MELTDOWN_INPUT":
        if (!meta?.roleId || state.phase !== "MELTDOWN" || !state.meltdown) return;
        this.applyMeltdownInput(meta.roleId, msg.moveX, msg.moveZ, msg.throwAt);
        return;
    }
  }

  // -------------------------------------------------------------------------
  // Lobby & Reconnection
  // -------------------------------------------------------------------------

  private async handleJoin(conn: Connection, rawName: string, sessionId: string): Promise<void> {
    let state = this.getState();
    const playerName = rawName.trim().slice(0, 20) || "Cadet";
    const allRoles: SeatRoleId[] = [...FACTION_IDS, "GAMESTAT"];

    // Reset finished room to a clean lobby if everyone left after POST_MATCH
    if (
      state.phase === "POST_MATCH" &&
      !allRoles.some((r) => state.seats[r].connected)
    ) {
      const code = this.safeRoomName() ?? state.roomCode;
      this.state = createInitialMatchState(code, `${code}-${Date.now()}`);
      state = this.state;
    }

    const currentHostConnected =
      state.hostSessionId !== null &&
      allRoles.some(
        (r) =>
          state.seats[r].sessionId === state.hostSessionId &&
          state.seats[r].connected,
      );
    if (!state.hostSessionId || (state.phase === "LOBBY" && !currentHostConnected)) {
      state.hostSessionId = sessionId;
    }

    // Reconnect to previously owned seat if matching sessionId
    let assignedRole: SeatRoleId | null = null;
    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      const seat = state.seats[roleId];
      if (seat.sessionId === sessionId) {
        seat.connected = true;
        seat.isBot = false;
        seat.displayName = playerName;
        assignedRole = roleId;
        break;
      }
    }

    // In lobby, auto-assign first available faction seat if none owned
    if (!assignedRole && state.phase === "LOBBY") {
      const openFaction = FACTION_IDS.find((fid) => state.seats[fid].sessionId === null);
      if (openFaction) {
        state.seats[openFaction] = {
          roleId: openFaction,
          isBot: false,
          playerId: conn.id,
          sessionId,
          displayName: playerName,
          connected: true,
          ready: false,
        };
        assignedRole = openFaction;
      }
    }

    const meta: ConnectionMeta = { sessionId, playerName, roleId: assignedRole };
    conn.setState(meta);

    await this.persist();
    this.broadcastSnapshots();
  }

  private async handleSelectRole(
    conn: Connection,
    meta: ConnectionMeta,
    targetRole: SeatRoleId,
  ): Promise<void> {
    const state = this.getState();
    if (state.phase !== "LOBBY") return;

    const desired = state.seats[targetRole];
    if (desired.sessionId && desired.sessionId !== meta.sessionId) {
      this.sendTo(conn, {
        type: "ERROR",
        code: "SEAT_TAKEN",
        message: "That seat is already claimed by another player.",
      });
      return;
    }

    // Release previous seat
    if (meta.roleId && state.seats[meta.roleId].sessionId === meta.sessionId) {
      state.seats[meta.roleId] = {
        roleId: meta.roleId,
        isBot: true,
        playerId: null,
        sessionId: null,
        displayName: meta.roleId,
        connected: false,
        ready: false,
      };
    }

    state.seats[targetRole] = {
      roleId: targetRole,
      isBot: false,
      playerId: conn.id,
      sessionId: meta.sessionId,
      displayName: meta.playerName,
      connected: true,
      ready: false,
    };

    conn.setState({ ...meta, roleId: targetRole });
    await this.persist();
    this.broadcastSnapshots();
  }

  private async handleStartMatch(seed?: string, _botFill = true): Promise<void> {
    const state = this.getState();
    if (seed) state.seed = seed;
    await this.beginNextRound();
  }

  private async handleDiplomacy(
    senderRole: SeatRoleId,
    msg: Extract<ClientMessage, { type: "DIPLOMACY_ACTION" }>,
  ): Promise<void> {
    const state = this.getState();
    const now = Date.now();

    if (msg.action === "CHAT" && msg.text) {
      const isSuperpowerWhisper =
        state.commsScrambledBetweenSuperpowers &&
        ((senderRole === "faction_01" && msg.targetId === "faction_02") ||
          (senderRole === "faction_02" && msg.targetId === "faction_01"));

      const entry = {
        id: `chat_${now}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now,
        senderRole,
        recipientRole: msg.targetId ?? ("ALL" as const),
        text: isSuperpowerWhisper
          ? "HOTLINE STATIC: [SIGNAL SCRAMBLED]"
          : msg.text.trim().slice(0, 200),
        scrambled: isSuperpowerWhisper,
      };

      state.chatLog = [...state.chatLog.slice(-49), entry];
      this.broadcastAll({ type: "CHAT_MESSAGE", entry });
      await this.persist();
      this.broadcastSnapshots();
      return;
    }

    if (msg.action === "TRADE_BALLS" && senderRole !== "GAMESTAT" && msg.targetId) {
      const res = executeBallTrade(
        state,
        senderRole,
        msg.targetId,
        msg.ballAmount ?? 3,
      );
      if (res.ok) {
        const entry = {
          id: `trade_${now}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          senderRole,
          recipientRole: msg.targetId,
          text: `[BALL TRANSFER] +${res.amount}`,
        };
        state.chatLog = [...state.chatLog.slice(-49), entry];
        this.broadcastAll({ type: "CHAT_MESSAGE", entry });
        await this.persist();
        this.broadcastSnapshots();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Authoritative Phase Machine & Durable Object Alarms
  // -------------------------------------------------------------------------

  private async setPhaseAndAlarm(phase: MatchState["phase"], durationMs: number): Promise<void> {
    const state = this.getState();
    const endsAt = Date.now() + durationMs;
    state.phase = phase;
    state.phaseEndsAt = endsAt;
    await this.persist();
    await this.ctx.storage.setAlarm(endsAt);

    this.broadcastAll({
      type: "PHASE_CHANGED",
      phase,
      round: state.round,
      endsAt,
      hazardId: state.activeHazardId,
      bulletinId: state.activeBulletinId,
    });
    this.broadcastSnapshots();
  }

  private async beginNextRound(): Promise<void> {
    const state = this.getState();
    if (state.round >= state.maxRounds) {
      await this.finishMatch(false);
      return;
    }

    startNewRound(state, this.nextRng());
    await this.setPhaseAndAlarm("BRIEFING", PHASE_DURATIONS_MS.BRIEFING);
  }

  private async runBotDiplomacyActions(): Promise<void> {
    const state = this.getState();
    const rng = this.nextRng();
    for (const fid of FACTION_IDS) {
      if (!state.seats[fid].isBot) continue;
      const decision = chooseBotDiplomacyPerk(state, fid, rng);
      if (decision.usePerk) {
        activateFactionPerk(state, fid, decision.targetId);
      }
    }
  }

  private async runBotLobSubmissions(): Promise<void> {
    const state = this.getState();
    const rng = this.nextRng();
    for (const fid of FACTION_IDS) {
      if (!state.seats[fid].isBot) continue;
      const lobs = chooseBotLobs(state, fid, rng);
      for (const lob of lobs) {
        validateAndQueueLob(state, fid, lob);
      }
    }
  }

  private async executeSimulationPhase(): Promise<void> {
    const state = this.getState();
    await this.runBotLobSubmissions();

    const outcome = resolveLobPhase(state, this.nextRng());

    if (outcome.facultyShutdownTriggered) {
      await this.finishMatch(true);
      return;
    }

    const focusLob = outcome.entries.find((e) => e.result.bodyShot !== null) ?? outcome.entries[0];
    this.broadcastAll({
      type: "LOB_RESOLUTION",
      entries: outcome.entries,
      cameraCue: {
        type: focusLob ? "BALL_TRACKER" : "TACTICAL_OVERVIEW",
        focusLobId: focusLob?.id,
        durationMs: PHASE_DURATIONS_MS.SIMULATION_PLAYBACK,
      },
    });

    if (outcome.meltdownTriggered) {
      await this.enterMeltdownPhase();
      return;
    }

    await this.setPhaseAndAlarm("SIMULATION_PLAYBACK", PHASE_DURATIONS_MS.SIMULATION_PLAYBACK);
  }

  private async enterDisputePhase(
    cardId: NonNullable<MatchState["activeDispute"]>["id"],
    filedBy: FactionId,
    referenceLobId?: string,
  ): Promise<void> {
    const state = this.getState();
    const now = Date.now();
    const { facultyShutdown } = openDispute(
      state,
      cardId,
      filedBy,
      now,
      PHASE_DURATIONS_MS.DISPUTE,
      referenceLobId,
    );

    if (facultyShutdown) {
      await this.finishMatch(true);
      return;
    }

    // Bots immediately cast their personality votes
    const rng = this.nextRng();
    if (state.activeDispute) {
      for (const fid of FACTION_IDS) {
        if (!state.seats[fid].isBot) continue;
        const vote = chooseBotDisputeVote(state, fid, state.activeDispute, rng);
        castDisputeVote(state, fid, vote);
      }
    }

    this.broadcastAll({
      type: "CHARACTER_BARK",
      speakerRole: filedBy,
      mood: "INDIGNANT",
      eventKey: "dispute_filed",
    });
    this.broadcastAll({
      type: "DISPUTE_OPENED",
      cardId,
      filedBy,
      endsAt: now + PHASE_DURATIONS_MS.DISPUTE,
    });
    await this.setPhaseAndAlarm("DISPUTE", PHASE_DURATIONS_MS.DISPUTE);
  }

  private async finishDisputePhase(): Promise<void> {
    const state = this.getState();
    const res = resolveActiveDispute(state);
    if (res) {
      this.broadcastAll({
        type: "DISPUTE_RESOLVED",
        cardId: res.cardId,
        ruling: res.ruling,
        tiltDeltas: res.tiltDeltas,
        globalTiltDelta: res.globalTiltDelta,
      });
      if (res.meltdownTriggered) {
        await this.enterMeltdownPhase();
        return;
      }
    }

    // Process next pending dispute or move to AUDIT
    const nextPending = state.pendingDisputeQueue.shift();
    if (nextPending) {
      await this.enterDisputePhase(
        nextPending.cardId,
        nextPending.filedBy,
        nextPending.referenceLobId,
      );
      return;
    }

    await this.setPhaseAndAlarm("AUDIT", PHASE_DURATIONS_MS.AUDIT);
  }

  private async enterMeltdownPhase(): Promise<void> {
    const state = this.getState();
    const now = Date.now();
    initializeMeltdown(state, now, PHASE_DURATIONS_MS.MELTDOWN);

    this.broadcastAll({
      type: "CHARACTER_BARK",
      speakerRole: "GAMESTAT",
      mood: "UNHINGED",
      eventKey: "meltdown_panic",
    });
    await this.persist();
    await this.ctx.storage.setAlarm(now + PHASE_DURATIONS_MS.MELTDOWN_TICK);

    this.broadcastAll({
      type: "PHASE_CHANGED",
      phase: "MELTDOWN",
      round: state.round,
      endsAt: state.phaseEndsAt,
      hazardId: state.activeHazardId,
      bulletinId: state.activeBulletinId,
    });
    this.broadcastSnapshots();
  }

  private applyMeltdownInput(
    roleId: SeatRoleId,
    moveX: number,
    moveZ: number,
    throwAt?: [number, number, number],
  ): void {
    const m = this.getState().meltdown;
    if (!m) return;
    const p = m.players[roleId];
    if (p.eliminated) return;

    const mag = Math.hypot(moveX, moveZ);
    const nx = mag > 1 ? moveX / mag : moveX;
    const nz = mag > 1 ? moveZ / mag : moveZ;
    p.vx = nx * 6.5;
    p.vz = nz * 6.5;

    const now = Date.now();
    if (throwAt && roleId !== "GAMESTAT" && now >= p.cooldownUntil) {
      p.cooldownUntil = now + 700;
      const dx = throwAt[0] - p.x;
      const dz = throwAt[2] - p.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = 17.5;
      m.balls.push({
        id: `mb_${now}_${Math.random().toString(36).slice(2, 5)}`,
        ownerRoleId: roleId,
        x: p.x,
        y: 1.3,
        z: p.z,
        vx: (dx / dist) * speed,
        vy: 3.2,
        vz: (dz / dist) * speed,
      });
    }
  }

  private async stepMeltdownTick(): Promise<void> {
    const state = this.getState();
    const m = state.meltdown;
    if (!m) return;

    const now = Date.now();
    const dt = PHASE_DURATIONS_MS.MELTDOWN_TICK / 1000;
    const rng = this.nextRng();

    // Bot inputs
    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      if (state.seats[roleId].isBot) {
        const input = computeBotMeltdownInput(state, roleId, rng);
        this.applyMeltdownInput(roleId, input.moveX, input.moveZ, input.throwAt);
      }
    }

    // Move players within court fences
    const positions = {} as Record<SeatRoleId, [number, number, boolean]>;
    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      const p = m.players[roleId];
      if (!p.eliminated) {
        p.x = Math.max(COURT_BOUNDS.MIN_X + 1, Math.min(COURT_BOUNDS.MAX_X - 1, p.x + p.vx * dt));
        p.z = Math.max(COURT_BOUNDS.MIN_Z + 1, Math.min(COURT_BOUNDS.MAX_Z - 1, p.z + p.vz * dt));
      }
      positions[roleId] = [Number(p.x.toFixed(2)), Number(p.z.toFixed(2)), p.eliminated];
    }

    // Advance dodgeballs & check hits (3 hits eliminates a player)
    const remainingBalls: typeof m.balls = [];
    for (const b of m.balls) {
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.y <= 0.05) continue;

      let hitSomeone = false;
      for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
        if (roleId === b.ownerRoleId) continue;
        const p = m.players[roleId];
        if (p.eliminated) continue;
        if (Math.hypot(b.x - p.x, b.z - p.z) <= 0.65) {
          p.hitsTaken += 1;
          if (p.hitsTaken >= 3) p.eliminated = true;
          hitSomeone = true;
          break;
        }
      }
      if (!hitSomeone) remainingBalls.push(b);
    }
    m.balls = remainingBalls;

    // Coach deLint marches closer to Court 14
    m.deLintDistance = computeDeLintDistance(state, now);

    this.broadcastAll({
      type: "MELTDOWN_TICK",
      positions,
      balls: m.balls,
      deLintDistance: m.deLintDistance,
    });

    const activeFactions = FACTION_IDS.filter((fid) => !m.players[fid].eliminated);
    if (now >= m.endsAt || activeFactions.length <= 1 || m.deLintDistance <= 0) {
      await this.finishMatch(false);
      return;
    }

    await this.ctx.storage.setAlarm(now + PHASE_DURATIONS_MS.MELTDOWN_TICK);
  }

  private async finishMatch(forcedFacultyShutdown: boolean): Promise<void> {
    const state = this.getState();
    const { endingId, winnerFactionId } = evaluateMatchEnding(state, forcedFacultyShutdown);
    state.phase = "POST_MATCH";
    state.phaseEndsAt = 0;
    await this.persist();

    this.broadcastAll({
      type: "MATCH_ENDED",
      endingId,
      winnerFactionId,
    });
    this.broadcastSnapshots();
  }

  override async alarm(): Promise<void> {
    if (!this.state) {
      const saved = await this.ctx.storage.get<MatchState>(STORAGE_KEY);
      if (saved) this.state = saved;
    }
    if (this.state?.roomCode && !this.safeRoomName()) {
      try {
        await this.setName(this.state.roomCode);
      } catch {
        // Ignore if already set
      }
    }
    await this.onAlarm();
  }

  async onAlarm(): Promise<void> {
    const state = this.getState();
    switch (state.phase) {
      case "BRIEFING":
        await this.runBotDiplomacyActions();
        await this.setPhaseAndAlarm("DIPLOMACY", PHASE_DURATIONS_MS.DIPLOMACY);
        return;

      case "DIPLOMACY":
        await this.setPhaseAndAlarm("LOB_INPUT", PHASE_DURATIONS_MS.LOB_INPUT);
        return;

      case "LOB_INPUT":
        await this.executeSimulationPhase();
        return;

      case "SIMULATION_PLAYBACK": {
        const nextDispute = state.pendingDisputeQueue.shift();
        if (nextDispute) {
          await this.enterDisputePhase(
            nextDispute.cardId,
            nextDispute.filedBy,
            nextDispute.referenceLobId,
          );
        } else {
          await this.setPhaseAndAlarm("AUDIT", PHASE_DURATIONS_MS.AUDIT);
        }
        return;
      }

      case "DISPUTE":
        await this.finishDisputePhase();
        return;

      case "AUDIT":
        await this.beginNextRound();
        return;

      case "MELTDOWN":
        await this.stepMeltdownTick();
        return;

      default:
        return;
    }
  }
}
