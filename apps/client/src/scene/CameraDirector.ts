// apps/client/src/scene/CameraDirector.ts

import type { CameraCueType } from "@shared/types/messages";
import * as THREE from "three";

/** Width of the courts in the overview shot, relative to its height. */
const COURT_ASPECT = 1.35;

/**
 * Priority-driven cinematic Camera Director using exponential damping and
 * trauma screen shake for whip-pan character close-ups, slow-mo lob tracking,
 * courtroom scrums, and chaotic Meltdown action.
 */
export class CameraDirector {
  public readonly camera: THREE.PerspectiveCamera;

  private activePreset: CameraCueType = "TACTICAL_OVERVIEW";
  private desiredPos = new THREE.Vector3(0, 26, 26);
  private desiredLook = new THREE.Vector3(0, 0, 0);
  private currentLook = new THREE.Vector3(0, 0, 0);

  private presetReturnAt = 0;
  private width = 1;
  private height = 1;
  /** Screen area covered by panels, in pixels: top, right, bottom, left. */
  private readonly insets = new THREE.Vector4();
  private readonly insetGap = new THREE.Vector4();
  private readonly desiredInsets = new THREE.Vector4();
  private trauma = 0;
  private dutchRoll = 0;
  private targetDutchRoll = 0;

  // User tactical orbit state
  private orbitYaw = 0;
  private orbitPitch = 0.82;
  private orbitDist = 34;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 240);
    this.recomputeOverviewGoal();
    this.camera.position.copy(this.desiredPos);
    this.currentLook.copy(this.desiredLook);
    this.camera.lookAt(this.currentLook);
  }

  public getActivePreset(): CameraCueType {
    return this.activePreset;
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = Math.max(1, height);
    this.camera.aspect = this.width / this.height;
    this.applyInsets();
  }

  /** Keeps the framed shot inside whatever part of the screen is not under a panel. */
  public setInsets(top: number, right: number, bottom: number, left: number): void {
    this.desiredInsets.set(top, right, bottom, left);
  }

  private applyInsets(): void {
    const { x: top, y: right, z: bottom, w: left } = this.insets;
    const freeW = Math.max(this.width * 0.4, this.width - left - right);
    const freeH = Math.max(this.height * 0.4, this.height - top - bottom);
    // On an upright phone, pull back until the full width of the courts fits
    const s = Math.min(
      1,
      freeW / this.width,
      freeH / this.height,
      freeW / (this.height * COURT_ASPECT),
    );
    this.camera.setViewOffset(
      this.width,
      this.height,
      -(left + (freeW - this.width * s) / 2) / s,
      -(top + (freeH - this.height * s) / 2) / s,
      this.width / s,
      this.height / s,
    );
  }

  public orbitBy(deltaX: number, deltaY: number): void {
    if (this.activePreset !== "TACTICAL_OVERVIEW") return;
    this.orbitYaw -= deltaX * 0.006;
    this.orbitPitch = THREE.MathUtils.clamp(
      this.orbitPitch + deltaY * 0.005,
      0.38,
      1.28,
    );
    this.recomputeOverviewGoal();
  }

  public zoomBy(deltaY: number): void {
    if (this.activePreset !== "TACTICAL_OVERVIEW") return;
    this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + deltaY * 0.025, 16, 52);
    this.recomputeOverviewGoal();
  }

  private recomputeOverviewGoal(): void {
    const horiz = Math.cos(this.orbitPitch) * this.orbitDist;
    this.desiredPos.set(
      Math.sin(this.orbitYaw) * horiz,
      Math.sin(this.orbitPitch) * this.orbitDist,
      Math.cos(this.orbitYaw) * horiz + 1.35,
    );
    this.desiredLook.set(0, 0, 1.35);
  }

  public setOverview(): void {
    this.activePreset = "TACTICAL_OVERVIEW";
    this.targetDutchRoll = 0;
    this.presetReturnAt = 0;
    this.recomputeOverviewGoal();
  }

  public resetOverviewAngle(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0.82;
    this.orbitDist = 34;
    this.setOverview();
  }

  public setShoulderLob(origin: THREE.Vector3, azimuth: number): void {
    this.activePreset = "SHOULDER_LOB";
    this.targetDutchRoll = 0;
    this.presetReturnAt = 0;
    const backX = -Math.sin(azimuth) * 6.8;
    const backZ = Math.cos(azimuth) * 6.8;
    this.desiredPos.set(origin.x + backX, 4.8, origin.z + backZ);
    this.desiredLook.set(
      origin.x + Math.sin(azimuth) * 14,
      1.1,
      origin.z - Math.cos(azimuth) * 14,
    );
  }

  public trackBall(ballPos: THREE.Vector3, impactHint: THREE.Vector3): void {
    this.activePreset = "BALL_TRACKER";
    this.targetDutchRoll = 0;
    const offset = new THREE.Vector3(6.2, 6.0, 8.2);
    this.desiredPos.copy(ballPos).add(offset);
    this.desiredPos.y = Math.max(4.2, this.desiredPos.y);
    this.desiredPos.z = Math.min(25, this.desiredPos.z);
    this.desiredLook.copy(ballPos).lerp(impactHint, 0.42);
  }

  public focusReaction(
    headPos: THREE.Vector3,
    facingDir: THREE.Vector3,
    tiltLevel: number,
    durationMs = 2200,
  ): void {
    this.activePreset = "CHARACTER_REACTION";
    this.presetReturnAt = performance.now() + durationMs;
    this.targetDutchRoll = tiltLevel >= 75 ? 0.085 : 0;
    this.desiredPos
      .copy(headPos)
      .addScaledVector(facingDir, 3.65)
      .add(new THREE.Vector3(0.45, 0.32, 0));
    this.desiredLook.copy(headPos).add(new THREE.Vector3(0, -0.22, 0));
  }

  public focusCourtroomScrum(): void {
    this.activePreset = "COURTROOM_SCRUM";
    this.targetDutchRoll = 0.03;
    this.presetReturnAt = 0;
    this.desiredPos.set(0.6, 4.9, 10.2);
    this.desiredLook.set(0, 1.1, 0.4);
  }

  public followMeltdownPlayer(playerPos: THREE.Vector3): void {
    this.activePreset = "MELTDOWN_CHAOS";
    this.targetDutchRoll = 0.04;
    this.presetReturnAt = 0;
    // Lean toward the middle, where the fight is, not the empty snow outside
    this.desiredPos.set(playerPos.x * 0.6, 13.5, playerPos.z * 0.72 + 14);
    this.desiredLook.set(playerPos.x * 0.72, 1.0, playerPos.z * 0.72 - 2.5);
  }

  public addShake(amount: number): void {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  public update(dt: number): void {
    if (
      this.presetReturnAt > 0 &&
      performance.now() >= this.presetReturnAt &&
      this.activePreset === "CHARACTER_REACTION"
    ) {
      this.setOverview();
    }

    const speed =
      this.activePreset === "CHARACTER_REACTION"
        ? 9.5
        : this.activePreset === "BALL_TRACKER"
          ? 7.5
          : 5.5;

    this.camera.position.x = THREE.MathUtils.damp(
      this.camera.position.x,
      this.desiredPos.x,
      speed,
      dt,
    );
    this.camera.position.y = THREE.MathUtils.damp(
      this.camera.position.y,
      this.desiredPos.y,
      speed,
      dt,
    );
    this.camera.position.z = THREE.MathUtils.damp(
      this.camera.position.z,
      this.desiredPos.z,
      speed,
      dt,
    );

    this.currentLook.x = THREE.MathUtils.damp(this.currentLook.x, this.desiredLook.x, speed, dt);
    this.currentLook.y = THREE.MathUtils.damp(this.currentLook.y, this.desiredLook.y, speed, dt);
    this.currentLook.z = THREE.MathUtils.damp(this.currentLook.z, this.desiredLook.z, speed, dt);

    // Trauma screen shake
    const shakeSq = this.trauma * this.trauma;
    if (shakeSq > 0.0005) {
      const t = performance.now() * 0.04;
      this.camera.position.x += Math.sin(t * 1.9) * shakeSq * 0.75;
      this.camera.position.y += Math.cos(t * 2.3) * shakeSq * 0.55;
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
    }

    if (!this.insets.equals(this.desiredInsets)) {
      this.insets.lerp(this.desiredInsets, 1 - Math.exp(-7 * dt));
      this.insetGap.subVectors(this.insets, this.desiredInsets);
      if (this.insetGap.lengthSq() < 0.5) this.insets.copy(this.desiredInsets);
      this.applyInsets();
    }
    this.camera.lookAt(this.currentLook);

    this.dutchRoll = THREE.MathUtils.damp(this.dutchRoll, this.targetDutchRoll, 6, dt);
    if (Math.abs(this.dutchRoll) > 0.001) {
      this.camera.rotateZ(this.dutchRoll);
    }
  }
}
