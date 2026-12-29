// packages/shared/src/types/state.ts

import type {
  BallisticTarget,
  HitClassification,
  LobCommand,
  LobSimulationResult,
  PlayerAvatarHitbox,
  SnowPatch,
  Vec3,
} from "../engine/ballistics";
import type {
  BulletinId,
  DisputeId,
  EndingId,
  FactionId,
  HazardId,
} from "./theme";

export type MatchPhase =
  | "LOBBY"
  | "BRIEFING"
  | "DIPLOMACY"
  | "LOB_INPUT"
  | "SIMULATION_PLAYBACK"
  | "DISPUTE"
  | "AUDIT"
  | "MELTDOWN"
  | "POST_MATCH";

export type CharacterMood = "SMUG" | "ANXIOUS" | "INDIGNANT" | "UNHINGED";

export type SeatRoleId = FactionId | "GAMESTAT";

export interface SeatAssignment {
  roleId: SeatRoleId;
  isBot: boolean;
  playerId: string | null;
  sessionId: string | null;
  displayName: string;
  connected: boolean;
  ready: boolean;
}

export interface CourtTargetState extends Omit<BallisticTarget, "intact"> {
  intact: boolean;
  maxHp: number;
  hp: number;
  lingeringFalloutRounds: number;
}

export interface FactionRuntimeState {
  factionId: FactionId;
  ballsRemaining: number;
  baseLaunchCap: number;
  currentLaunchCap: number;
  ballsQueuedThisRound: number;
  ballsLaunchedThisRound: number;
  tilt: number; // 0..100
  mood: CharacterMood;
  strategicScore: number;
  perkUsesRemaining: number;
  perkActiveThisRound: boolean;
  isNeutral: boolean;
  bunkerMentalityActive: boolean;
  rivalFactionId: FactionId | null;
  ceasefireWith: FactionId | null;
  ceasefireRoundsLeft: number;
  absorbedHeavyDamageLastRound: boolean;
  reticleJitterActive: boolean;
  inActiveDispute: boolean;
  damageTakenThisRound: number;
  wasAttackedThisRound: boolean;
  /** Formal objections this faction may still file this match. */
  disputeFilingsLeft: number;
  /** Set by a ball gift: votes with the giver in their next dispute and holds fire on them. */
  owesFavorTo: FactionId | null;
  /** Whole-match totals behind strategicScore (see computeStrategicScore). */
  damageDealtTotal: number;
  damageSustainedTotal: number;
  scoreBonus: number;
  scoreAtRoundStart: number;
  tiltAtRoundStart: number;
}

/** One target's worth of consequences from one lob, kept so rulings can undo or amend it. */
export interface AppliedTargetDamage {
  readonly targetId: string;
  readonly ownerId: FactionId;
  readonly classification: HitClassification;
  damage: number;
  victimTiltGain: number;
  falloutAdded: number;
}

export interface LobOutcome {
  applied: AppliedTargetDamage[];
  footFault: boolean;
  /** A light target that the crosswind nudged as this lob came down. */
  windDriftTargetId: string | null;
  /** Set once a ruling has struck this lob from the record. */
  voided: boolean;
}

export interface QueuedLobEntry {
  readonly id: string;
  readonly factionId: FactionId;
  readonly command: LobCommand;
  readonly costBalls: number;
}

export interface VerifiedLobEntry {
  readonly id: string;
  readonly factionId: FactionId;
  readonly command: LobCommand;
  readonly result: LobSimulationResult;
  readonly outcome: LobOutcome;
}

export interface ActiveDisputeState {
  id: DisputeId;
  filedBy: FactionId;
  referenceLobId?: string;
  votes: Partial<Record<FactionId, "A" | "B">>;
  gamestatRuling?: "A" | "B";
  endsAt: number;
}

export interface MeltdownPlayerState {
  roleId: SeatRoleId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hitsTaken: number;
  hitsLanded: number;
  eliminated: boolean;
  cooldownUntil: number;
  /** Brief grace after being hit so one kid cannot be juggled. */
  safeUntil: number;
}

export interface LiveMeltdownBall {
  id: string;
  ownerRoleId: SeatRoleId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface MeltdownState {
  startedAt: number;
  endsAt: number;
  deLintDistance: number; // 100 -> 0 meters; 0 triggers Faculty Shutdown
  players: Record<SeatRoleId, MeltdownPlayerState>;
  balls: LiveMeltdownBall[];
}

export interface ChatLogEntry {
  id: string;
  timestamp: number;
  senderRole: SeatRoleId | "SYSTEM";
  recipientRole?: FactionId | "ALL";
  text: string;
  scrambled?: boolean;
}

export interface MatchState {
  roomCode: string;
  seed: string;
  hostSessionId: string | null;
  round: number;
  maxRounds: number;
  phase: MatchPhase;
  phaseEndsAt: number;
  wind: Vec3;
  snowLevel: number; // 0..100
  globalTilt: number; // 0..100
  whiteBeanieActive: boolean;
  nuclearWinterRoundsLeft: number;
  doubleYieldActive: boolean;
  activeHazardId: HazardId | null;
  activeBulletinId: BulletinId | null;
  commsScrambledBetweenSuperpowers: boolean;
  spasexActive: boolean;
  seats: Record<SeatRoleId, SeatAssignment>;
  factions: Record<FactionId, FactionRuntimeState>;
  targets: CourtTargetState[];
  avatars: PlayerAvatarHitbox[];
  snowPatches: SnowPatch[];
  queuedLobs: QueuedLobEntry[];
  lastRoundResults: VerifiedLobEntry[];
  pendingDisputeQueue: { cardId: DisputeId; filedBy: FactionId; referenceLobId?: string }[];
  activeDispute: ActiveDisputeState | null;
  /** Phase to resume once the current dispute is settled. */
  disputeReturnPhase: "DIPLOMACY" | "AUDIT";
  /** `cardId:lobId` keys already ruled on, so nobody can relitigate them. */
  ruledDisputeKeys: string[];
  /** 0..3. Noise and body shots raise it; at 3 the faculty storm the courts. */
  facultyAlert: number;
  /** The last salvo tipped the match over; Meltdown starts once it has played out. */
  meltdownPending: boolean;
  meltdown: MeltdownState | null;
  chatLog: ChatLogEntry[];
  endingId: EndingId | null;
  winnerFactionId: FactionId | null;
  finalScores: Record<FactionId, number> | null;
}

export type PublicMatchState = Omit<MatchState, "queuedLobs"> & {
  queuedLobCounts: Record<FactionId, number | null>;
};
