// packages/shared/src/types/messages.ts

import type { LobCommand } from "../engine/ballistics";
import type {
  CharacterMood,
  ChatLogEntry,
  LiveMeltdownBall,
  MatchPhase,
  PublicMatchState,
  SeatRoleId,
  VerifiedLobEntry,
} from "./state";
import type {
  BulletinId,
  DisputeId,
  EndingId,
  FactionBarkEvent,
  FactionId,
  HazardId,
} from "./theme";

export type CameraCueType =
  | "TACTICAL_OVERVIEW"
  | "SHOULDER_LOB"
  | "BALL_TRACKER"
  | "CHARACTER_REACTION"
  | "COURTROOM_SCRUM"
  | "MELTDOWN_CHAOS";

export interface CameraCue {
  type: CameraCueType;
  focusRoleId?: SeatRoleId;
  focusLobId?: string;
  durationMs?: number;
}

export type ClientMessage =
  | { type: "JOIN_ROOM"; playerName: string; sessionId: string }
  | { type: "SELECT_ROLE"; roleId: SeatRoleId }
  | { type: "SET_READY"; ready: boolean }
  | { type: "START_MATCH"; seed?: string; botFill: boolean }
  | {
      type: "DIPLOMACY_ACTION";
      action: "PROPOSE_CEASEFIRE" | "TRADE_BALLS" | "CHAT";
      targetId?: FactionId;
      ballAmount?: number;
      text?: string;
    }
  | { type: "USE_PERK"; targetId?: FactionId }
  | { type: "QUEUE_LOB"; lob: LobCommand }
  | { type: "CLEAR_QUEUED_LOBS" }
  | { type: "FILE_DISPUTE"; cardId: DisputeId; referenceLobId?: string }
  | { type: "CAST_DISPUTE_VOTE"; ruling: "A" | "B" }
  | { type: "GAMESTAT_TOGGLE_WHITE_BEANIE"; active: boolean }
  | { type: "BREAK_MAGIC_CIRCLE" }
  | {
      type: "MELTDOWN_INPUT";
      moveX: number;
      moveZ: number;
      throwAt?: [number, number, number];
    };

export type ServerMessage =
  | {
      type: "STATE_SNAPSHOT";
      state: PublicMatchState;
      yourRole: SeatRoleId | null;
      isHost: boolean;
    }
  | {
      type: "PHASE_CHANGED";
      phase: MatchPhase;
      round: number;
      endsAt: number;
      hazardId: HazardId | null;
      bulletinId: BulletinId | null;
    }
  | {
      type: "LOB_RESOLUTION";
      entries: VerifiedLobEntry[];
      cameraCue: CameraCue;
    }
  | {
      type: "DISPUTE_OPENED";
      cardId: DisputeId;
      filedBy: FactionId;
      endsAt: number;
    }
  | {
      type: "DISPUTE_RESOLVED";
      cardId: DisputeId;
      ruling: "A" | "B";
      tiltDeltas: Partial<Record<FactionId, number>>;
      globalTiltDelta: number;
    }
  | {
      type: "CHARACTER_BARK";
      speakerRole: SeatRoleId | "PEMULIS" | "TROELTSCH" | "DELINT";
      mood: CharacterMood;
      eventKey: FactionBarkEvent | string;
    }
  | {
      type: "CHAT_MESSAGE";
      entry: ChatLogEntry;
    }
  | {
      type: "MELTDOWN_TICK";
      /** x, z, eliminated, hits taken */
      positions: Record<SeatRoleId, [number, number, boolean, number]>;
      balls: LiveMeltdownBall[];
      deLintDistance: number;
    }
  | {
      type: "MATCH_ENDED";
      endingId: EndingId;
      winnerFactionId: FactionId | null;
      finalScores: Record<FactionId, number> | null;
    }
  | {
      type: "ERROR";
      code: string;
      message: string;
    };
