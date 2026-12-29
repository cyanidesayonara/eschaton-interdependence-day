// apps/client/src/scene/StageCast.ts

import { FACTION_BASELINES } from "@shared/data/courtLayout";
import type { ActiveDisputeState, PublicMatchState, SeatRoleId } from "@shared/types/state";
import {
  FACTION_IDS,
  type FactionId,
  type SpectatorTheme,
  type ThemeConfig,
} from "@shared/types/theme";
import * as THREE from "three";
import { CharacterRig, type RigAction } from "./CharacterRig";
import { PAVILION, buildMonitor, buildPavilion } from "./Props";

interface CourtKids {
  readonly leader: CharacterRig;
  readonly companion: CharacterRig | null;
  /** The one who stands on the launch spot and swings. */
  readonly launcher: CharacterRig;
}

interface Spectator {
  readonly theme: SpectatorTheme;
  readonly rig: CharacterRig;
}

const LORD_SPOT = { x: 0, z: -1.15 } as const;
const COMPANION_GAP = 1.5;
/** Where kids crowd the cart, as offsets from it. First two face each other. */
const SCRUM_SPOTS: readonly (readonly [number, number])[] = [
  [1.5, 2.0],
  [-1.5, 2.0],
  [2.9, 0.3],
  [-2.9, 0.3],
  [2.4, -1.9],
  [-2.4, -1.9],
];

const CAP_TRUCE = "#ffffff";
const CAP_CRISIS = "#dc2626";

/**
 * Everyone with a face: the players, the referee, and the older kids watching.
 * Turns match events into who runs where, who looks at what, and who loses it.
 */
export class StageCast {
  private readonly kids = new Map<FactionId, CourtKids>();
  private readonly referee: CharacterRig;
  private readonly spectators: Spectator[] = [];
  private readonly wornMonitor: THREE.Group;
  private readonly scene: THREE.Scene;

  private phase: PublicMatchState["phase"] = "LOBBY";
  private scrumKey: string | null = null;
  private outburstIn = 0;
  private glanceIn = 0;
  private crashIn = 0;
  private watched: THREE.Vector3 | null = null;

  /** Fired when the referee's head meets the monitor. */
  public onMonitorCrash: (() => void) | null = null;

  constructor(scene: THREE.Scene, theme: ThemeConfig) {
    this.scene = scene;
    for (const fid of FACTION_IDS) {
      const f = theme.factions[fid];
      const leader = new CharacterRig({ appearance: f.appearance });
      const companion = f.companion
        ? new CharacterRig({ appearance: f.companion.appearance })
        : null;
      const launcher = f.launcher === "companion" && companion ? companion : leader;
      this.kids.set(fid, { leader, companion, launcher });
      scene.add(leader.root);
      if (companion) scene.add(companion.root);
    }

    this.referee = new CharacterRig({ appearance: theme.sideline.gamestat.appearance });
    scene.add(this.referee.root);
    this.wornMonitor = buildMonitor(new THREE.MeshBasicMaterial(), true);

    const n = theme.sideline.spectators.length;
    const xs = theme.sideline.spectators.map((_, i) => (i - (n - 1) / 2) * PAVILION.SPACING);
    if (n > 0) scene.add(buildPavilion(xs));
    theme.sideline.spectators.forEach((spec, i) => {
      const rig = new CharacterRig({ appearance: spec.appearance, seated: true, scale: 1.5 });
      rig.placeAt(xs[i]!, PAVILION.DECK_Y, PAVILION.Z, xs[i]! * 0.6, 0);
      scene.add(rig.root);
      this.spectators.push({ theme: spec, rig });
    });
    this.reset();
  }

  /** Beside the launcher, toward the outside of the court. */
  private companionSpot(fid: FactionId): { x: number; z: number } {
    const b = FACTION_BASELINES[fid];
    return Math.abs(b.z) > Math.abs(b.x)
      ? { x: b.x + Math.sign(b.x) * COMPANION_GAP, z: b.z - Math.sign(b.z) * 0.3 }
      : { x: b.x - Math.sign(b.x) * 0.3, z: b.z + Math.sign(b.z) * COMPANION_GAP };
  }

  public reset(): void {
    this.phase = "LOBBY";
    this.scrumKey = null;
    this.watched = null;
    this.crashIn = 0;
    this.referee.takeOffHead(this.wornMonitor);
    for (const [fid, k] of this.kids) {
      const base = FACTION_BASELINES[fid];
      for (const rig of [k.leader, k.companion]) {
        if (!rig) continue;
        const spot = rig === k.launcher ? base : this.companionSpot(fid);
        rig.reset();
        rig.placeAt(spot.x, 0, spot.z, 0, 0);
      }
    }
    this.referee.reset();
    this.referee.placeAt(LORD_SPOT.x, 0, LORD_SPOT.z, 0, 10);
    for (const s of this.spectators) {
      s.rig.reset();
      s.rig.setSeated(true);
    }
  }

  public rigFor(roleId: SeatRoleId): CharacterRig {
    return roleId === "GAMESTAT" ? this.referee : this.kids.get(roleId)!.leader;
  }

  public sync(state: PublicMatchState): void {
    const entering = state.phase !== this.phase;
    this.phase = state.phase;
    for (const [fid, k] of this.kids) {
      const mood = state.factions[fid].mood;
      k.leader.setMood(mood);
      k.companion?.setMood(mood === "SMUG" ? "SMUG" : mood === "UNHINGED" ? "INDIGNANT" : "ANXIOUS");
    }
    this.referee.setMood(
      state.phase === "MELTDOWN" || state.globalTilt >= 80
        ? "UNHINGED"
        : state.globalTilt >= 45 || state.phase === "DISPUTE"
          ? "ANXIOUS"
          : "SMUG",
    );
    this.referee.setHeadgearColor(
      state.phase === "MELTDOWN" ? CAP_CRISIS : state.whiteBeanieActive ? CAP_TRUCE : null,
    );

    if (state.phase === "DISPUTE" && state.activeDispute) {
      this.gatherAtCart(state, state.activeDispute);
    } else if (this.scrumKey) {
      this.breakUpScrum();
    }
    if (entering && state.phase === "MELTDOWN") this.startMeltdown();
    if (entering && state.phase === "BRIEFING" && state.activeHazardId === "hazard_pavilion_clatter") {
      this.spectatorsWith("relaxed").forEach((s) => s.rig.play("leap"));
    }
  }

  // -------------------------------------------------------------------------
  // Disputes: everyone crowds the cart
  // -------------------------------------------------------------------------

  private gatherAtCart(state: PublicMatchState, dispute: ActiveDisputeState): void {
    const key = `${dispute.id}:${dispute.referenceLobId ?? ""}:${dispute.filedBy}`;
    if (this.scrumKey === key) return;
    this.scrumKey = key;
    const accused =
      state.lastRoundResults.find((l) => l.id === dispute.referenceLobId)?.factionId ?? null;
    const order = [
      dispute.filedBy,
      ...(accused ? [accused] : []),
      ...FACTION_IDS.filter((f) => f !== dispute.filedBy && f !== accused),
    ];
    order.forEach((fid, i) => {
      const [x, z] = SCRUM_SPOTS[i]!;
      const rig = this.kids.get(fid)!.leader;
      rig.goal.set(x, 0, z);
      if (i < 2) rig.faceRestToward(-x * 0.2, z + 0.4);
      else rig.faceRestToward(0, 0);
      rig.setArguing(i < 2);
    });
    for (const s of this.spectators) {
      if (s.theme.temperament === "absorbed") s.rig.setArguing(true);
      if (s.theme.temperament === "furious") s.rig.setSeated(false);
    }
    this.outburstIn = 0.8;
  }

  private breakUpScrum(): void {
    this.scrumKey = null;
    for (const [fid, k] of this.kids) {
      k.leader.setArguing(false);
      const spot = k.leader === k.launcher ? FACTION_BASELINES[fid] : this.companionSpot(fid);
      k.leader.goal.set(spot.x, 0, spot.z);
      k.leader.faceRestToward(0, 0);
    }
    for (const s of this.spectators) {
      s.rig.setArguing(false);
      s.rig.setSeated(true);
    }
  }

  // -------------------------------------------------------------------------
  // Lobs
  // -------------------------------------------------------------------------

  public swing(fid: FactionId): void {
    this.kids.get(fid)?.launcher.play("swing");
  }

  public watch(point: THREE.Vector3 | null): void {
    this.watched = point;
  }

  public reactToImpact(
    shooter: FactionId,
    hits: readonly { ownerId: FactionId; big: boolean }[],
  ): void {
    const victims = new Map<FactionId, boolean>();
    for (const h of hits) {
      if (h.ownerId !== shooter) victims.set(h.ownerId, (victims.get(h.ownerId) ?? false) || h.big);
    }
    for (const [fid, big] of victims) {
      const k = this.kids.get(fid)!;
      k.leader.play(big ? (Math.random() < 0.5 ? "despair" : "stomp") : "flinch");
      k.companion?.play(big ? "despair" : "flinch");
    }
    if (victims.size > 0) {
      const k = this.kids.get(shooter)!;
      if (Math.random() < 0.6) k.leader.play("cheer");
      else k.companion?.play("cheer");
      if ([...victims.values()].some(Boolean)) {
        this.spectatorsWith("relaxed").forEach((s) => s.rig.play("cheer"));
      }
    }
  }

  public reactToBodyShot(shooter: FactionId, victim: SeatRoleId | null): void {
    if (victim && victim !== "GAMESTAT") {
      this.kids.get(victim)!.launcher.play("bodyhit");
      const other = this.kids.get(victim)!;
      if (other.leader !== other.launcher) other.leader.play("stomp");
    }
    for (const [fid, k] of this.kids) {
      if (fid === victim) continue;
      k.leader.play(fid === shooter ? "cheer" : "leap");
      k.companion?.play("leap");
    }
    this.referee.play("despair");
    for (const s of this.spectators) {
      if (s.theme.temperament === "furious") {
        s.rig.setSeated(false);
        s.rig.play("stomp");
      } else if (s.theme.temperament !== "absorbed") {
        s.rig.play("leap");
      }
    }
  }

  // -------------------------------------------------------------------------
  // Meltdown
  // -------------------------------------------------------------------------

  private startMeltdown(): void {
    this.scrumKey = null;
    this.referee.play("leap");
    this.crashIn = 0.55;
    for (const k of this.kids.values()) k.leader.setArguing(false);
    for (const s of this.spectators) {
      s.rig.setArguing(false);
      if (s.theme.temperament === "furious") {
        s.rig.setSeated(false);
        s.rig.play("despair");
      } else if (s.theme.temperament === "absorbed") {
        s.rig.setFeelingFace(true);
      }
    }
  }

  public moveInMeltdown(
    roleId: SeatRoleId,
    x: number,
    z: number,
    eliminated: boolean,
    justHit: boolean,
  ): void {
    const rig = this.rigFor(roleId);
    if (!eliminated) {
      const moving = Math.hypot(x - rig.root.position.x, z - rig.root.position.z) > 0.25;
      rig.goal.set(x, 0, z);
      if (!moving) rig.faceRestToward(0, 0);
      if (justHit) rig.play("bodyhit");
    }
    rig.setEliminated(eliminated);
    const companion = roleId === "GAMESTAT" ? null : this.kids.get(roleId)!.companion;
    if (companion) {
      // Teammates tag along just behind, close enough to be in the way
      const behind = rig.getForward().multiplyScalar(-1.4);
      companion.goal.set(x + behind.x, 0, z + behind.z);
      companion.setMood("UNHINGED");
    }
  }

  public throwBall(roleId: SeatRoleId, towardX: number, towardZ: number): void {
    const rig = this.rigFor(roleId);
    rig.faceRestToward(towardX, towardZ);
    rig.play("throw");
  }

  // -------------------------------------------------------------------------
  // Speech and ambient life
  // -------------------------------------------------------------------------

  public spectatorSpeaks(temperament: SpectatorTheme["temperament"], durationMs: number): void {
    for (const s of this.spectatorsWith(temperament)) s.rig.speak(durationMs);
  }

  private spectatorsWith(t: SpectatorTheme["temperament"]): Spectator[] {
    return this.spectators.filter((s) => s.theme.temperament === t);
  }

  private everyone(): CharacterRig[] {
    const out: CharacterRig[] = [this.referee, ...this.spectators.map((s) => s.rig)];
    for (const k of this.kids.values()) out.push(k.leader, ...(k.companion ? [k.companion] : []));
    return out;
  }

  public update(dt: number, windSpeed: number): void {
    if (this.crashIn > 0) {
      this.crashIn -= dt;
      if (this.crashIn <= 0) {
        this.referee.wearOnHead(this.wornMonitor);
        this.onMonitorCrash?.();
      }
    }

    this.outburstIn -= dt;
    if (this.outburstIn <= 0) {
      this.outburstIn = 1.6 + Math.random() * 1.8;
      const heated = this.phase === "DISPUTE" || this.phase === "MELTDOWN";
      if (heated) {
        const moves: RigAction[] = ["point", "stomp", "despair"];
        const move = moves[Math.floor(Math.random() * moves.length)]!;
        for (const s of this.spectatorsWith("furious")) s.rig.play(move);
      }
    }

    this.directGazes(dt);
    for (const rig of this.everyone()) rig.update(dt, windSpeed);
  }

  /** Eyes on the ball in flight; otherwise, eyes on each other. */
  private directGazes(dt: number): void {
    if (this.watched) {
      for (const rig of this.everyone()) rig.lookAt(this.watched, 0.4);
      return;
    }
    this.glanceIn -= dt;
    if (this.glanceIn > 0) return;
    this.glanceIn = 0.35;
    const all = this.everyone();
    const watcher = all[Math.floor(Math.random() * all.length)]!;
    const subject = all[Math.floor(Math.random() * all.length)]!;
    if (watcher !== subject) watcher.lookAt(subject.getHeadWorldPosition(), 1.2 + Math.random() * 2.5);
  }

  public dispose(): void {
    for (const rig of this.everyone()) this.scene.remove(rig.root);
  }
}
