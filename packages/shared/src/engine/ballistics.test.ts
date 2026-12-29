import { describe, expect, it } from "vitest";
import {
  type BallisticEnvironment,
  type BallisticTarget,
  type LobCommand,
  PHYSICS,
  evaluateBlastDamage,
  previewTrajectory,
  simulateLob,
} from "./ballistics";

const EMPTY_ENV: BallisticEnvironment = {
  wind: { x: 0, y: 0, z: 0 },
  nets: [],
  snowPatches: [],
  targets: [],
  players: [],
};

const BASE_LOB: LobCommand = {
  shooterFactionId: "faction_01",
  origin: { x: 0, y: 1.5, z: 12 },
  azimuth: 0,
  elevation: 0.72,
  power: 0.75,
  topspin: 0,
  sidespin: 0,
  warhead: "STANDARD_5MT",
};

describe("Deterministic 3D Ballistics Engine", () => {
  it("produces bit-for-bit identical results across repeated runs", () => {
    const windyEnv: BallisticEnvironment = {
      ...EMPTY_ENV,
      wind: { x: 7.5, y: -0.4, z: -2.2 },
    };
    const lob: LobCommand = { ...BASE_LOB, topspin: 0.6, sidespin: -0.4 };
    expect(simulateLob(lob, windyEnv, { meltingSnowActive: true })).toEqual(
      simulateLob(lob, windyEnv, { meltingSnowActive: true }),
    );
  });

  it("bends high-arc lobs laterally in crosswind and applies SOVWAR resistance", () => {
    const calm = simulateLob(BASE_LOB, EMPTY_ENV);
    const windyEnv: BallisticEnvironment = { ...EMPTY_ENV, wind: { x: 10, y: 0, z: 0 } };
    const normalWind = simulateLob(BASE_LOB, windyEnv);
    const sovwarWind = simulateLob(BASE_LOB, windyEnv, { windResistanceMultiplier: 0.75 });

    expect(calm.flights[0]!.firstBouncePoint!.x).toBeCloseTo(0, 5);
    expect(normalWind.flights[0]!.firstBouncePoint!.x).toBeGreaterThan(1.5);
    expect(sovwarWind.flights[0]!.firstBouncePoint!.x).toBeLessThan(
      normalWind.flights[0]!.firstBouncePoint!.x * 0.85,
    );
  });

  it("applies 3D Magnus spin and melting-snow bounce attenuation", () => {
    const dry = simulateLob(BASE_LOB, EMPTY_ENV);
    const wet = simulateLob(BASE_LOB, EMPTY_ENV, { meltingSnowActive: true });
    expect(wet.flights[0]!.bouncedOnSnow).toBe(true);
    expect(wet.flights[0]!.firstBounceMaxHeight).toBeLessThan(
      dry.flights[0]!.firstBounceMaxHeight * 0.35,
    );
  });

  it("splits MIRV_SPREAD into 3 warheads at apex and evaluates Karachi grazes", () => {
    const mirv = simulateLob({ ...BASE_LOB, warhead: "MIRV_SPREAD" }, EMPTY_ENV);
    expect(mirv.flights).toHaveLength(3);

    const targets: BallisticTarget[] = [
      {
        id: "t_graze",
        ownerId: "faction_04",
        type: "silo",
        position: { x: 0.85, y: 0, z: 0 },
        radius: 0.4,
        height: 0.2,
        intact: true,
      },
    ];
    const blast = evaluateBlastDamage({ x: 0, y: 0, z: 0 }, "STANDARD_5MT", targets);
    expect(blast.targetHits[0]?.classification).toBe("GRAZE");
    expect(blast.disputeTriggers).toContain("dispute_karachi_graze");
    expect(blast.effectiveBlastRadius).toBe(PHYSICS.BASE_BLAST_RADIUS.STANDARD_5MT);
  });

  it("supports SOUTHAF wind-compensated trajectory preview", () => {
    const windyEnv: BallisticEnvironment = { ...EMPTY_ENV, wind: { x: -9, y: 0, z: 0 } };
    const blind = previewTrajectory(BASE_LOB, windyEnv, {}, { includeWind: false });
    const grudge = previewTrajectory(BASE_LOB, windyEnv, {}, { includeWind: true });
    expect(grudge[grudge.length - 1]!.position.x).toBeLessThan(
      blind[blind.length - 1]!.position.x - 2.0,
    );
  });
});
