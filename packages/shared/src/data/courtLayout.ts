// packages/shared/src/data/courtLayout.ts

import type {
  NetBarrier,
  PlayerAvatarHitbox,
  Vec3,
} from "../engine/ballistics";
import type { CourtTargetState } from "../types/state";
import type { FactionId, TargetTypeId } from "../types/theme";

/**
 * 4-court world layout (Courts 11–14) arranged in a 2x2 grid centered at (0, 0, 0).
 * X spans [-18, +18] (36m wide), Z spans [-14, +14] (28m deep).
 * Otis P. Lord's GAMESTAT CRT cart sits on the central intersection at (0, 0, 0).
 */
export const COURT_BOUNDS = {
  MIN_X: -18,
  MAX_X: 18,
  MIN_Z: -14,
  MAX_Z: 14,
  GAMESTAT_CART_POS: { x: 0, y: 0, z: 0 } as Vec3,
} as const;

export const COURT_NETS: readonly NetBarrier[] = [
  { id: "net_nw", start: { x: -17, z: -7 }, end: { x: -2, z: -7 }, height: 0.96 },
  { id: "net_ne", start: { x: 2, z: -7 }, end: { x: 17, z: -7 }, height: 0.96 },
  { id: "net_sw", start: { x: -17, z: 7 }, end: { x: -2, z: 7 }, height: 0.96 },
  { id: "net_se", start: { x: 2, z: 7 }, end: { x: 17, z: 7 }, height: 0.96 },
];

export const FACTION_BASELINES: Record<FactionId, Vec3> = {
  faction_01: { x: -10, y: 0, z: 13.2 },  // AMNAT (SW baseline)
  faction_02: { x: 10, y: 0, z: -13.2 },  // SOVWAR (NE baseline)
  faction_03: { x: 15.5, y: 0, z: 4.5 },  // REDCHI (East sideline)
  faction_04: { x: -15.5, y: 0, z: -4.5 },// INDPAK (West sideline)
  faction_05: { x: -10, y: 0, z: -13.2 }, // IRLIBSYR (NW baseline)
  faction_06: { x: 10, y: 0, z: 13.2 },   // SOUTHAF (SE baseline)
};

interface TargetBlueprint {
  readonly suffix: string;
  readonly type: TargetTypeId;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly maxHp: number;
}

const TARGET_LAYOUTS: Record<FactionId, readonly TargetBlueprint[]> = {
  // Superpowers (AMNAT, SOVWAR): 5 targets including big winter parkas
  faction_01: [
    { suffix: "parka_dc", type: "major_city", x: -11.5, z: 10.5, radius: 0.85, height: 0.35, maxHp: 120 },
    { suffix: "parka_ny", type: "major_city", x: -7.0, z: 9.8, radius: 0.85, height: 0.35, maxHp: 120 },
    { suffix: "silo_nd", type: "silo", x: -13.8, z: 8.2, radius: 0.42, height: 0.25, maxHp: 90 },
    { suffix: "beanie_provo", type: "minor_city", x: -5.2, z: 11.4, radius: 0.38, height: 0.22, maxHp: 80 },
    { suffix: "duffel_nato", type: "infra", x: -9.2, z: 8.0, radius: 0.65, height: 0.32, maxHp: 100 },
  ],
  faction_02: [
    { suffix: "parka_moscow", type: "major_city", x: 11.5, z: -10.5, radius: 0.85, height: 0.35, maxHp: 120 },
    { suffix: "parka_lenin", type: "major_city", x: 7.0, z: -9.8, radius: 0.85, height: 0.35, maxHp: 120 },
    { suffix: "silo_ural", type: "silo", x: 13.8, z: -8.2, radius: 0.42, height: 0.25, maxHp: 90 },
    { suffix: "beanie_minsk", type: "minor_city", x: 5.2, z: -11.4, radius: 0.38, height: 0.22, maxHp: 80 },
    { suffix: "duffel_pact", type: "infra", x: 9.2, z: -8.0, radius: 0.65, height: 0.32, maxHp: 100 },
  ],
  // Regional powers: 4 tighter, harder-to-hit targets
  faction_03: [
    { suffix: "beanie_beijing", type: "major_city", x: 12.2, z: 2.2, radius: 0.58, height: 0.26, maxHp: 110 },
    { suffix: "beanie_shanghai", type: "minor_city", x: 9.0, z: 4.0, radius: 0.36, height: 0.2, maxHp: 85 },
    { suffix: "silo_gobi", type: "silo", x: 14.0, z: 5.2, radius: 0.38, height: 0.24, maxHp: 90 },
    { suffix: "duffel_grid", type: "infra", x: 11.2, z: 5.6, radius: 0.55, height: 0.28, maxHp: 95 },
  ],
  faction_04: [
    { suffix: "beanie_delhi", type: "major_city", x: -12.2, z: -2.2, radius: 0.58, height: 0.26, maxHp: 110 },
    { suffix: "sneaker_karachi", type: "silo", x: -9.0, z: -4.0, radius: 0.38, height: 0.24, maxHp: 90 },
    { suffix: "beanie_lahore", type: "minor_city", x: -14.0, z: -5.2, radius: 0.36, height: 0.2, maxHp: 85 },
    { suffix: "duffel_indus", type: "infra", x: -11.2, z: -5.6, radius: 0.55, height: 0.28, maxHp: 95 },
  ],
  faction_05: [
    { suffix: "beanie_tehran", type: "major_city", x: -11.2, z: -10.8, radius: 0.56, height: 0.26, maxHp: 105 },
    { suffix: "silo_tripoli", type: "silo", x: -7.2, z: -9.6, radius: 0.38, height: 0.24, maxHp: 90 },
    { suffix: "beanie_damascus", type: "minor_city", x: -5.4, z: -11.6, radius: 0.35, height: 0.2, maxHp: 80 },
    { suffix: "duffel_levant", type: "infra", x: -9.5, z: -8.3, radius: 0.54, height: 0.28, maxHp: 95 },
  ],
  faction_06: [
    { suffix: "beanie_pretoria", type: "major_city", x: 11.2, z: 10.8, radius: 0.56, height: 0.26, maxHp: 105 },
    { suffix: "silo_cape", type: "silo", x: 7.2, z: 9.6, radius: 0.38, height: 0.24, maxHp: 90 },
    { suffix: "beanie_durban", type: "minor_city", x: 5.4, z: 11.6, radius: 0.35, height: 0.2, maxHp: 80 },
    { suffix: "duffel_veld", type: "infra", x: 9.5, z: 8.3, radius: 0.54, height: 0.28, maxHp: 95 },
  ],
};

export function createInitialTargets(): CourtTargetState[] {
  const result: CourtTargetState[] = [];
  (Object.keys(TARGET_LAYOUTS) as FactionId[]).forEach((factionId) => {
    for (const bp of TARGET_LAYOUTS[factionId]) {
      result.push({
        id: `${factionId}_${bp.suffix}`,
        ownerId: factionId,
        type: bp.type,
        position: { x: bp.x, y: 0, z: bp.z },
        radius: bp.radius,
        height: bp.height,
        intact: true,
        maxHp: bp.maxHp,
        hp: bp.maxHp,
        lingeringFalloutRounds: 0,
      });
    }
  });
  return result;
}

export function createInitialAvatars(): PlayerAvatarHitbox[] {
  return (Object.keys(FACTION_BASELINES) as FactionId[]).map((factionId) => ({
    playerId: `avatar_${factionId}`,
    factionId,
    position: { ...FACTION_BASELINES[factionId] },
    radius: 0.38,
    height: 1.72,
  }));
}

/**
 * Deterministic Mulberry32 PRNG from a string seed (used by Daily Skirmish & Server).
 */
export function createSeededRng(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
