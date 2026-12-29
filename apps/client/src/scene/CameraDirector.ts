// apps/client/src/scene/CameraDirector.ts

import type { CameraCueType } from "@shared/types/messages";
import * as THREE from "three";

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
  private trauma = 0;
  private dutchRoll = 0;
  private targetDutchRoll = 0;

  // User tactical orbit state
  private orbitYaw = 0;
  private orbitPitch = 0.82;
  private orbitDist = 37.5;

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
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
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
    this.orbitDist = 37.5;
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
    this.desiredPos.set(5.8, 4.2, 6.2);
    this.desiredLook.set(0, 1.35, 0);
  }

  public followMeltdownPlayer(playerPos: THREE.Vector3): void {
    this.activePreset = "MELTDOWN_CHAOS";
    this.targetDutchRoll = 0.04;
    this.presetReturnAt = 0;
    this.desiredPos.set(playerPos.x * 0.7, 13.5, playerPos.z + 13.5);
    this.desiredLook.set(playerPos.x, 1.0, playerPos.z - 2.0);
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

    this.camera.lookAt(this.currentLook);

    this.dutchRoll = THREE.MathUtils.damp(this.dutchRoll, this.targetDutchRoll, 6, dt);
    if (Math.abs(this.dutchRoll) > 0.001) {
      this.camera.rotateZ(this.dutchRoll);
    }
  }
}
