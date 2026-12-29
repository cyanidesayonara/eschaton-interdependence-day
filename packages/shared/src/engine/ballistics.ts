// packages/shared/src/engine/ballistics.ts

import type { DisputeId, FactionId, TargetTypeId } from "../types/theme";

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export type WarheadType =
  | "STANDARD_5MT"
  | "AIRBURST_5MT"
  | "MIRV_SPREAD"
  | "GROUND_BURST_DUD";

export interface NetBarrier {
  readonly id: string;
  readonly start: Vec2;
  readonly end: Vec2;
  readonly height: number;
}

export interface SnowPatch {
  readonly center: Vec2;
  readonly radius: number;
}

export interface BallisticTarget {
  readonly id: string;
  readonly ownerId: FactionId;
  readonly type: TargetTypeId;
  readonly position: Vec3;
  readonly radius: number;
  readonly height: number;
  readonly intact: boolean;
}

export interface PlayerAvatarHitbox {
  readonly playerId: string;
  readonly factionId: FactionId;
  readonly position: Vec3;
  readonly radius: number;
  readonly height: number;
}

export interface LobCommand {
  readonly shooterFactionId: FactionId;
  readonly origin: Vec3;
  readonly azimuth: number;
  readonly elevation: number;
  readonly power: number;
  readonly topspin: number;
  readonly sidespin: number;
  readonly warhead: WarheadType;
  readonly airburstHeight?: number;
}

export interface LobModifiers {
  readonly windResistanceMultiplier?: number;
  readonly blastRadiusMultiplier?: number;
  readonly meltingSnowActive?: boolean;
  readonly flatBallActive?: boolean;
  readonly nuclearWinterActive?: boolean;
  readonly doubleYieldActive?: boolean;
  /** Round-based damage scaling so opening salvos sting instead of cripple. */
  readonly yieldMultiplier?: number;
}

export interface BallisticEnvironment {
  readonly wind: Vec3;
  readonly nets: readonly NetBarrier[];
  readonly snowPatches: readonly SnowPatch[];
  readonly targets: readonly BallisticTarget[];
  readonly players: readonly PlayerAvatarHitbox[];
}

export interface TrajectorySample {
  readonly t: number;
  readonly position: Vec3;
  readonly velocity: Vec3;
}

export type HitClassification = "DIRECT" | "GRAZE" | "INDIRECT";

export interface TargetDamageResult {
  readonly targetId: string;
  readonly ownerId: FactionId;
  readonly classification: HitClassification;
  readonly distanceMeters: number;
  readonly edgeDistanceMeters: number;
  readonly damage: number;
  readonly lingeringFalloutMultiplier: number;
  readonly disputeTrigger?: DisputeId;
}

export interface BodyShotResult {
  readonly victimPlayerId: string;
  readonly victimFactionId: FactionId;
  readonly impactPoint: Vec3;
  readonly time: number;
}

export interface WarheadFlightResult {
  readonly subIndex: number;
  readonly samples: readonly TrajectorySample[];
  readonly firstBouncePoint: Vec3 | null;
  readonly firstBounceMaxHeight: number;
  readonly detonationPoint: Vec3;
  readonly detonationTime: number;
  readonly effectiveBlastRadius: number;
  readonly hitNet: boolean;
  readonly netClip: boolean;
  readonly bouncedOnSnow: boolean;
  readonly isPotentialDud: boolean;
  readonly bodyShot: BodyShotResult | null;
  readonly targetHits: readonly TargetDamageResult[];
  readonly disputeTriggers: readonly DisputeId[];
}

export interface LobSimulationResult {
  readonly warhead: WarheadType;
  readonly carrierSamples: readonly TrajectorySample[] | null;
  readonly splitPoint: Vec3 | null;
  readonly flights: readonly WarheadFlightResult[];
  readonly allTargetHits: readonly TargetDamageResult[];
  readonly bodyShot: BodyShotResult | null;
  readonly disputeTriggers: readonly DisputeId[];
}

export const PHYSICS = {
  GRAVITY: 9.81,
  DT: 1 / 120,
  MAX_SIM_TIME: 6.5,
  SAMPLE_STRIDE: 4,
  BALL_RADIUS: 0.0335,
  DRAG_K: 0.021,
  MAGNUS_K: 0.015,
  MAX_SPIN_RAD_S: 28.0,
  MIN_SPEED: 6.0,
  MAX_SPEED: 24.0,
  FLAT_BALL_SPEED_MULT: 0.89,
  FLAT_BALL_RESTITUTION_MULT: 0.65,
  DRY_RESTITUTION: 0.68,
  DRY_GROUND_FRICTION: 0.86,
  MELTING_SNOW_RESTITUTION_MULT: 0.5,
  SNOW_GROUND_FRICTION: 0.68,
  DUD_BOUNCE_VY_THRESHOLD: 1.65,
  SPIN_BOUNCE_KICK: 0.9,
  NET_CORD_TOLERANCE: 0.12,
  NET_CLIP_SPEED_MULT: 0.55,
  NET_REBOUND_MULT: 0.25,
  SHOOTER_GRACE_TIME: 0.25,
  BASE_BLAST_RADIUS: {
    STANDARD_5MT: 2.6,
    AIRBURST_5MT: 3.5,
    MIRV_SPREAD: 1.7,
    GROUND_BURST_DUD: 1.95,
  } as const satisfies Record<WarheadType, number>,
  DEFAULT_AIRBURST_HEIGHT: 2.5,
  KARACHI_GRAZE_MARGIN: 0.5,
  MIRV_AZIMUTH_OFFSETS: [-0.075, 0, 0.075] as const,
  MIRV_SPEED_MULTS: [0.94, 1.0, 1.06] as const,
  /**
   * A kid can sidestep a looping lob but not a line drive: a ball only counts as
   * a body shot before its first bounce and while |vy| <= this * horizontal speed.
   */
  BODY_SHOT_MAX_STEEPNESS: 0.5,
} as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function horizDist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

function intersectSegment2D(
  px: number,
  pz: number,
  qx: number,
  qz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number | null {
  const rx = qx - px;
  const rz = qz - pz;
  const sx = bx - ax;
  const sz = bz - az;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const apx = ax - px;
  const apz = az - pz;
  const t = (apx * sz - apz * sx) / denom;
  const u = (apx * rz - apz * rx) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

function isOnSnowSurface(
  x: number,
  z: number,
  env: BallisticEnvironment,
  modifiers: LobModifiers,
): boolean {
  if (modifiers.meltingSnowActive) return true;
  for (const patch of env.snowPatches) {
    const dx = x - patch.center.x;
    const dz = z - patch.center.z;
    if (dx * dx + dz * dz <= patch.radius * patch.radius) return true;
  }
  return false;
}

function checkDirectTargetContact(
  pos: Vec3,
  targets: readonly BallisticTarget[],
): BallisticTarget | null {
  for (const target of targets) {
    if (!target.intact) continue;
    if (pos.y <= target.height + PHYSICS.BALL_RADIUS) {
      const d = horizDist(pos, target.position);
      if (d <= target.radius + PHYSICS.BALL_RADIUS) return target;
    }
  }
  return null;
}

function checkAvatarBodyShot(
  pos: Vec3,
  t: number,
  shooterFactionId: FactionId,
  players: readonly PlayerAvatarHitbox[],
): BodyShotResult | null {
  for (const player of players) {
    if (player.factionId === shooterFactionId && t < PHYSICS.SHOOTER_GRACE_TIME) {
      continue;
    }
    if (pos.y >= player.position.y && pos.y <= player.position.y + player.height) {
      const d = horizDist(pos, player.position);
      if (d <= player.radius + PHYSICS.BALL_RADIUS) {
        return {
          victimPlayerId: player.playerId,
          victimFactionId: player.factionId,
          impactPoint: { x: pos.x, y: pos.y, z: pos.z },
          time: t,
        };
      }
    }
  }
  return null;
}

export function evaluateBlastDamage(
  detonationPoint: Vec3,
  warhead: WarheadType,
  targets: readonly BallisticTarget[],
  modifiers: LobModifiers = {},
): {
  readonly effectiveBlastRadius: number;
  readonly targetHits: readonly TargetDamageResult[];
  readonly disputeTriggers: readonly DisputeId[];
} {
  const radiusMult = modifiers.blastRadiusMultiplier ?? 1.0;
  const effectiveBlastRadius = PHYSICS.BASE_BLAST_RADIUS[warhead] * radiusMult;
  const thermalMult = modifiers.nuclearWinterActive ? 0.5 : 1.0;
  const yieldMult = modifiers.doubleYieldActive ? 2.0 : 1.0;
  const totalDamageMult = thermalMult * yieldMult * (modifiers.yieldMultiplier ?? 1.0);
  const lingeringFalloutMultiplier = warhead === "GROUND_BURST_DUD" ? 2.0 : 1.0;
  const airburstBonus = warhead === "AIRBURST_5MT" ? 0.9 : 1.0;

  const targetHits: TargetDamageResult[] = [];
  const disputeSet = new Set<DisputeId>();

  for (const target of targets) {
    if (!target.intact) continue;
    const distanceMeters = horizDist(detonationPoint, target.position);
    const edgeDistanceMeters = Math.max(0, distanceMeters - target.radius);

    let classification: HitClassification | null = null;
    let baseDamage = 0;
    let disputeTrigger: DisputeId | undefined;

    if (distanceMeters <= target.radius + PHYSICS.BALL_RADIUS) {
      classification = "DIRECT";
      baseDamage = 100 * airburstBonus;
    } else if (edgeDistanceMeters <= PHYSICS.KARACHI_GRAZE_MARGIN) {
      classification = "GRAZE";
      baseDamage = 65 * airburstBonus;
      disputeTrigger = "dispute_karachi_graze";
      disputeSet.add("dispute_karachi_graze");
    } else if (edgeDistanceMeters <= effectiveBlastRadius) {
      classification = "INDIRECT";
      const falloff = 1 - edgeDistanceMeters / effectiveBlastRadius;
      baseDamage = (20 + 60 * falloff * falloff) * airburstBonus;
    }

    if (classification !== null) {
      targetHits.push({
        targetId: target.id,
        ownerId: target.ownerId,
        classification,
        distanceMeters,
        edgeDistanceMeters,
        damage: Math.round(baseDamage * totalDamageMult),
        lingeringFalloutMultiplier,
        ...(disputeTrigger ? { disputeTrigger } : {}),
      });
    }
  }

  return {
    effectiveBlastRadius,
    targetHits,
    disputeTriggers: Array.from(disputeSet),
  };
}

interface SingleFlightParams {
  readonly subIndex: number;
  readonly shooterFactionId: FactionId;
  readonly startPos: Vec3;
  readonly startVel: Vec3;
  readonly startTime: number;
  readonly azimuth: number;
  readonly topspin: number;
  readonly sidespin: number;
  readonly warhead: WarheadType;
  readonly airburstHeight: number;
  readonly stopAtApex?: boolean;
}

function integrateFlight(
  params: SingleFlightParams,
  env: BallisticEnvironment,
  modifiers: LobModifiers,
): WarheadFlightResult {
  const dt = PHYSICS.DT;
  const windExposure = modifiers.windResistanceMultiplier ?? 1.0;
  const wx = env.wind.x * windExposure;
  const wy = env.wind.y * windExposure;
  const wz = env.wind.z * windExposure;
  const rightX = Math.cos(params.azimuth);
  const rightZ = Math.sin(params.azimuth);

  let px = params.startPos.x;
  let py = params.startPos.y;
  let pz = params.startPos.z;
  let vx = params.startVel.x;
  let vy = params.startVel.y;
  let vz = params.startVel.z;
  let topspin = clamp(params.topspin, -1, 1);
  let sidespin = clamp(params.sidespin, -1, 1);

  let t = params.startTime;
  let step = 0;
  let bounceCount = 0;
  let firstBouncePoint: Vec3 | null = null;
  let firstBounceMaxHeight = 0;
  let hitNet = false;
  let netClip = false;
  let bouncedOnSnow = false;
  let isPotentialDud = false;
  let bodyShot: BodyShotResult | null = null;

  const samples: TrajectorySample[] = [
    { t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } },
  ];
  const maxSteps = Math.ceil(PHYSICS.MAX_SIM_TIME / dt);

  while (step < maxSteps) {
    const prevX = px;
    const prevY = py;
    const prevZ = pz;
    const prevVy = vy;

    const rvx = vx - wx;
    const rvy = vy - wy;
    const rvz = vz - wz;
    const relSpeed = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);

    const dragFactor = -PHYSICS.DRAG_K * relSpeed;
    const axDrag = dragFactor * rvx;
    const ayDrag = dragFactor * rvy;
    const azDrag = dragFactor * rvz;

    const omX = -topspin * PHYSICS.MAX_SPIN_RAD_S * rightX;
    const omY = -sidespin * PHYSICS.MAX_SPIN_RAD_S;
    const omZ = -topspin * PHYSICS.MAX_SPIN_RAD_S * rightZ;

    const axMag = PHYSICS.MAGNUS_K * (omY * rvz - omZ * rvy);
    const ayMag = PHYSICS.MAGNUS_K * (omZ * rvx - omX * rvz);
    const azMag = PHYSICS.MAGNUS_K * (omX * rvy - omY * rvx);

    vx += (axDrag + axMag) * dt;
    vy += (-PHYSICS.GRAVITY + ayDrag + ayMag) * dt;
    vz += (azDrag + azMag) * dt;

    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    t += dt;
    step += 1;

    if (bounceCount === 1 && py > firstBounceMaxHeight) {
      firstBounceMaxHeight = py;
    }

    if (params.stopAtApex && prevVy > 0 && vy <= 0) {
      samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
      break;
    }

    for (const net of env.nets) {
      const hitT = intersectSegment2D(prevX, prevZ, px, pz, net.start.x, net.start.z, net.end.x, net.end.z);
      if (hitT !== null) {
        const crossY = prevY + (py - prevY) * hitT;
        if (crossY <= net.height + PHYSICS.BALL_RADIUS) {
          if (crossY >= net.height - PHYSICS.NET_CORD_TOLERANCE) {
            netClip = true;
            vx *= PHYSICS.NET_CLIP_SPEED_MULT;
            vz *= PHYSICS.NET_CLIP_SPEED_MULT;
            vy = Math.max(vy * 0.5, 1.4);
          } else {
            hitNet = true;
            const nLen = Math.hypot(net.end.x - net.start.x, net.end.z - net.start.z);
            const nx = -(net.end.z - net.start.z) / (nLen || 1);
            const nz = (net.end.x - net.start.x) / (nLen || 1);
            const dot = vx * nx + vz * nz;
            vx = (vx - 2 * dot * nx) * PHYSICS.NET_REBOUND_MULT;
            vz = (vz - 2 * dot * nz) * PHYSICS.NET_REBOUND_MULT;
            vy *= 0.35;
            px = prevX + (px - prevX) * Math.max(0, hitT - 0.05);
            pz = prevZ + (pz - prevZ) * Math.max(0, hitT - 0.05);
          }
          break;
        }
      }
    }

    if (!params.stopAtApex) {
      const isLineDrive =
        bounceCount === 0 &&
        !hitNet &&
        Math.abs(vy) <= PHYSICS.BODY_SHOT_MAX_STEEPNESS * Math.sqrt(vx * vx + vz * vz);
      const hitAvatar = isLineDrive
        ? checkAvatarBodyShot({ x: px, y: py, z: pz }, t, params.shooterFactionId, env.players)
        : null;
      if (hitAvatar) {
        bodyShot = hitAvatar;
        samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
        break;
      }
    }

    if (!params.stopAtApex && params.warhead === "AIRBURST_5MT" && vy < 0 && py <= params.airburstHeight) {
      samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
      break;
    }

    if (!params.stopAtApex) {
      const directTarget = checkDirectTargetContact({ x: px, y: py, z: pz }, env.targets);
      if (directTarget) {
        samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
        break;
      }
    }

    if (py <= PHYSICS.BALL_RADIUS && vy < 0) {
      py = PHYSICS.BALL_RADIUS;
      bounceCount += 1;
      const onSnow = isOnSnowSurface(px, pz, env, modifiers);
      if (onSnow) bouncedOnSnow = true;

      let restitution = PHYSICS.DRY_RESTITUTION;
      if (onSnow) restitution *= PHYSICS.MELTING_SNOW_RESTITUTION_MULT;
      if (modifiers.flatBallActive) restitution *= PHYSICS.FLAT_BALL_RESTITUTION_MULT;

      const groundFriction = onSnow ? PHYSICS.SNOW_GROUND_FRICTION : PHYSICS.DRY_GROUND_FRICTION;
      const reboundVy = -vy * restitution;

      if (bounceCount === 1) {
        firstBouncePoint = { x: px, y: py, z: pz };
        firstBounceMaxHeight = py;
        const hSpeed = Math.hypot(vx, vz);
        if (hSpeed > 0.05) {
          const kickFactor = onSnow ? 0.35 : 1.0;
          const deltaH = topspin * PHYSICS.SPIN_BOUNCE_KICK * kickFactor;
          const nextHSpeed = Math.max(0, hSpeed * groundFriction + deltaH);
          const scale = nextHSpeed / hSpeed;
          vx *= scale;
          vz *= scale;
        }
        vy = reboundVy;
        topspin *= 0.5;
        sidespin *= 0.5;
        samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });

        if (reboundVy < PHYSICS.DUD_BOUNCE_VY_THRESHOLD) {
          if (onSnow || modifiers.flatBallActive || hitNet) isPotentialDud = true;
          break;
        }
      } else {
        samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
        break;
      }
    } else if (step % PHYSICS.SAMPLE_STRIDE === 0) {
      samples.push({ t, position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } });
    }
  }

  const detonationPoint: Vec3 = { x: px, y: py, z: pz };
  if (params.stopAtApex || bodyShot) {
    return {
      subIndex: params.subIndex,
      samples,
      firstBouncePoint,
      firstBounceMaxHeight,
      detonationPoint,
      detonationTime: t,
      effectiveBlastRadius: 0,
      hitNet,
      netClip,
      bouncedOnSnow,
      isPotentialDud,
      bodyShot,
      targetHits: [],
      disputeTriggers: bodyShot ? ["dispute_player_gear"] : [],
    };
  }

  const blast = evaluateBlastDamage(detonationPoint, params.warhead, env.targets, modifiers);
  const disputes = new Set<DisputeId>(blast.disputeTriggers);
  if (isPotentialDud) disputes.add("dispute_bald_dud");

  return {
    subIndex: params.subIndex,
    samples,
    firstBouncePoint,
    firstBounceMaxHeight,
    detonationPoint,
    detonationTime: t,
    effectiveBlastRadius: blast.effectiveBlastRadius,
    hitNet,
    netClip,
    bouncedOnSnow,
    isPotentialDud,
    bodyShot: null,
    targetHits: blast.targetHits,
    disputeTriggers: Array.from(disputes),
  };
}

export function computeLaunchVelocity(command: LobCommand, modifiers: LobModifiers = {}): Vec3 {
  const power = clamp(command.power, 0.1, 1.0);
  const elevation = clamp(command.elevation, 0.05, 1.4);
  let speed = PHYSICS.MIN_SPEED + (PHYSICS.MAX_SPEED - PHYSICS.MIN_SPEED) * power;
  if (modifiers.flatBallActive) speed *= PHYSICS.FLAT_BALL_SPEED_MULT;
  const cosEl = Math.cos(elevation);
  return {
    x: Math.sin(command.azimuth) * cosEl * speed,
    y: Math.sin(elevation) * speed,
    z: -Math.cos(command.azimuth) * cosEl * speed,
  };
}

export function simulateLob(
  command: LobCommand,
  env: BallisticEnvironment,
  modifiers: LobModifiers = {},
): LobSimulationResult {
  const launchVel = computeLaunchVelocity(command, modifiers);
  const airburstHeight = command.airburstHeight ?? PHYSICS.DEFAULT_AIRBURST_HEIGHT;

  if (command.warhead === "MIRV_SPREAD") {
    const carrier = integrateFlight(
      {
        subIndex: -1,
        shooterFactionId: command.shooterFactionId,
        startPos: command.origin,
        startVel: launchVel,
        startTime: 0,
        azimuth: command.azimuth,
        topspin: command.topspin,
        sidespin: command.sidespin,
        warhead: "MIRV_SPREAD",
        airburstHeight,
        stopAtApex: true,
      },
      env,
      modifiers,
    );

    const lastCarrier = carrier.samples[carrier.samples.length - 1];
    const splitPos = lastCarrier ? lastCarrier.position : carrier.detonationPoint;
    const splitVel = lastCarrier ? lastCarrier.velocity : { x: 0, y: 0, z: 0 };
    const splitTime = carrier.detonationTime;
    const baseHorizSpeed = Math.hypot(splitVel.x, splitVel.z);
    const baseAz = Math.atan2(splitVel.x, -splitVel.z);

    const flights: WarheadFlightResult[] = PHYSICS.MIRV_AZIMUTH_OFFSETS.map((azOffset, idx) => {
      const speedMult = PHYSICS.MIRV_SPEED_MULTS[idx] ?? 1.0;
      const subAz = baseAz + azOffset;
      const subHorizSpeed = baseHorizSpeed * speedMult;
      return integrateFlight(
        {
          subIndex: idx,
          shooterFactionId: command.shooterFactionId,
          startPos: splitPos,
          startVel: {
            x: Math.sin(subAz) * subHorizSpeed,
            y: splitVel.y,
            z: -Math.cos(subAz) * subHorizSpeed,
          },
          startTime: splitTime,
          azimuth: subAz,
          topspin: command.topspin,
          sidespin: command.sidespin,
          warhead: "MIRV_SPREAD",
          airburstHeight,
        },
        env,
        modifiers,
      );
    });

    const allTargetHits = flights.flatMap((f) => f.targetHits);
    const bodyShot = flights.find((f) => f.bodyShot !== null)?.bodyShot ?? null;
    const disputeSet = new Set<DisputeId>();
    for (const f of flights) for (const d of f.disputeTriggers) disputeSet.add(d);

    return {
      warhead: "MIRV_SPREAD",
      carrierSamples: carrier.samples,
      splitPoint: splitPos,
      flights,
      allTargetHits,
      bodyShot,
      disputeTriggers: Array.from(disputeSet),
    };
  }

  const single = integrateFlight(
    {
      subIndex: 0,
      shooterFactionId: command.shooterFactionId,
      startPos: command.origin,
      startVel: launchVel,
      startTime: 0,
      azimuth: command.azimuth,
      topspin: command.topspin,
      sidespin: command.sidespin,
      warhead: command.warhead,
      airburstHeight,
    },
    env,
    modifiers,
  );

  return {
    warhead: command.warhead,
    carrierSamples: null,
    splitPoint: null,
    flights: [single],
    allTargetHits: single.targetHits,
    bodyShot: single.bodyShot,
    disputeTriggers: single.disputeTriggers,
  };
}

export function previewTrajectory(
  command: LobCommand,
  env: BallisticEnvironment,
  modifiers: LobModifiers = {},
  options: { readonly includeWind: boolean } = { includeWind: false },
): readonly TrajectorySample[] {
  const previewEnv: BallisticEnvironment = options.includeWind
    ? env
    : { ...env, wind: { x: 0, y: 0, z: 0 } };
  const sim = simulateLob(command, previewEnv, modifiers);
  if (sim.carrierSamples) {
    const centerFlight = sim.flights[1] ?? sim.flights[0];
    return centerFlight
      ? [...sim.carrierSamples, ...centerFlight.samples.slice(1)]
      : sim.carrierSamples;
  }
  return sim.flights[0]?.samples ?? [];
}
