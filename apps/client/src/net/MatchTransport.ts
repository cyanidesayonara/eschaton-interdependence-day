// apps/client/src/net/MatchTransport.ts

import type { MatchStatsTracker } from "@shared/engine/awards";
import type { ClientMessage, ServerMessage } from "@shared/types/messages";
import type { PublicMatchState, SeatRoleId } from "@shared/types/state";

export type ServerMessageListener = (msg: ServerMessage) => void;

export interface MatchTransport {
  readonly mode: "LOCAL" | "ONLINE";
  readonly sessionId: string;
  send(msg: ClientMessage): void;
  onMessage(listener: ServerMessageListener): () => void;
  disconnect(): void;
  /** Optional solo-mode convenience to advance current timer immediately. */
  skipPhase?(): void;
  getLatestState(): PublicMatchState | null;
  getYourRole(): SeatRoleId | null;
  getIsHost(): boolean;
  getStats(): MatchStatsTracker;
}
