// apps/client/src/net/RoomClient.ts

import {
  type MatchStatsTracker,
  createMatchStatsTracker,
} from "@shared/engine/awards";
import type { ClientMessage, ServerMessage } from "@shared/types/messages";
import type { PublicMatchState, SeatRoleId } from "@shared/types/state";
import PartySocket from "partysocket";
import type { MatchTransport, ServerMessageListener } from "./MatchTransport";

export class RoomClient implements MatchTransport {
  public readonly mode = "ONLINE" as const;
  public readonly sessionId: string;

  private socket: PartySocket | null = null;
  private listeners = new Set<ServerMessageListener>();
  private latestState: PublicMatchState | null = null;
  private yourRole: SeatRoleId | null = null;
  private isHost = false;
  private pendingOutbound: ClientMessage[] = [];
  private stats: MatchStatsTracker = createMatchStatsTracker();

  constructor() {
    // Use window.name so refreshing the SAME tab reconnects seamlessly, while opening
    // a new/duplicated tab always creates a fresh sessionId for 2-tab multiplayer!
    let tabSessionId: string | null = null;
    if (typeof window !== "undefined" && window.name.startsWith("eschaton_sess_")) {
      tabSessionId = window.name;
    } else {
      tabSessionId = `eschaton_sess_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      if (typeof window !== "undefined") {
        window.name = tabSessionId;
      }
    }
    this.sessionId = tabSessionId;
    if (typeof sessionStorage !== "undefined") {
      try {
        sessionStorage.setItem("eschaton_session_id", this.sessionId);
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  public connect(roomCode: string, playerName: string): void {
    this.disconnect();
    this.stats = createMatchStatsTracker();
    this.pendingOutbound = [];
    const envHost = (
      import.meta as ImportMeta & { env?: Record<string, string | undefined> }
    ).env?.VITE_PARTY_HOST;
    const isLocalOrigin =
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1");
    const host =
      envHost && envHost.trim().length > 0
        ? envHost.trim()
        : isLocalOrigin
          ? window.location.host
          : "localhost:8787";

    this.socket = new PartySocket({
      host,
      party: "eschaton-room",
      room: roomCode.trim().toUpperCase(),
    });

    this.socket.addEventListener("open", () => {
      this.socket?.send(
        JSON.stringify({
          type: "JOIN_ROOM",
          playerName,
          sessionId: this.sessionId,
        } satisfies ClientMessage),
      );
      while (this.pendingOutbound.length > 0) {
        const next = this.pendingOutbound.shift();
        if (next) this.socket?.send(JSON.stringify(next));
      }
    });

    this.socket.addEventListener("message", (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as ServerMessage;
        this.trackMessageStats(msg);
        for (const listener of this.listeners) listener(msg);
      } catch (err) {
        console.error("Failed to parse server message", err);
      }
    });
  }

  private trackMessageStats(msg: ServerMessage): void {
    switch (msg.type) {
      case "STATE_SNAPSHOT":
        this.latestState = msg.state;
        this.yourRole = msg.yourRole;
        this.isHost = msg.isHost;
        break;
      case "PHASE_CHANGED":
        if (msg.phase === "MELTDOWN") this.stats.meltdownOccurred = true;
        break;
      case "DISPUTE_OPENED":
        this.stats.disputesFiledBy[msg.filedBy] =
          (this.stats.disputesFiledBy[msg.filedBy] ?? 0) + 1;
        break;
      case "DISPUTE_RESOLVED":
        if (msg.cardId === "dispute_snow_winter" && msg.ruling === "B") {
          this.stats.nuclearWinterRuled = true;
        }
        break;
      case "LOB_RESOLUTION":
        for (const entry of msg.entries) {
          this.stats.totalBallsLaunched += 1;
          if (entry.result.bodyShot) {
            this.stats.bodyShotsLandedBy[entry.factionId] =
              (this.stats.bodyShotsLandedBy[entry.factionId] ?? 0) + 1;
          }
        }
        break;
      case "CHAT_MESSAGE":
        if (
          msg.entry.senderRole !== "SYSTEM" &&
          msg.entry.senderRole !== "GAMESTAT"
        ) {
          const fid = msg.entry.senderRole;
          this.stats.chatMessagesSentBy[fid] =
            (this.stats.chatMessagesSentBy[fid] ?? 0) + 1;
        }
        break;
      default:
        break;
    }
  }

  public send(msg: ClientMessage): void {
    if (!this.socket) return;
    if (this.socket.readyState !== WebSocket.OPEN) {
      this.pendingOutbound.push(msg);
      return;
    }
    this.socket.send(JSON.stringify(msg));
  }

  public onMessage(listener: ServerMessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getLatestState(): PublicMatchState | null {
    return this.latestState;
  }

  public getYourRole(): SeatRoleId | null {
    return this.yourRole;
  }

  public getIsHost(): boolean {
    return this.isHost;
  }

  public getStats(): MatchStatsTracker {
    return this.stats;
  }

  public disconnect(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
