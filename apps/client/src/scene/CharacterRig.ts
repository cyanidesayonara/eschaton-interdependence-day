// apps/client/src/scene/CharacterRig.ts

import type { CharacterMood, SeatRoleId } from "@shared/types/state";
import * as THREE from "three";
import { addInkOutline, createToonMaterial } from "./ToonMaterials";

export interface CharacterRigConfig {
  readonly roleId: SeatRoleId;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly skinColor: string;
  readonly hat: string;
  readonly hair?: string;
  readonly accessory: string;
}

/**
 * Stylized cartoon 3D character rig with procedural 256x256 canvas facial
 * expressions (SMUG, ANXIOUS, INDIGNANT, UNHINGED), lip-flap speech animation,
 * distinct character props, and squash-and-stretch idle/recoil motion.
 */
export class CharacterRig {
  public readonly roleId: SeatRoleId;
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly faceCanvas: HTMLCanvasElement;
  private readonly faceCtx: CanvasRenderingContext2D;
  private readonly faceTexture: THREE.CanvasTexture;

  private propellerMesh: THREE.Group | null = null;
  private whiteBeanieMesh: THREE.Mesh | null = null;
  private racquetArm: THREE.Group | null = null;

  private mood: CharacterMood = "SMUG";
  private speakingUntil = 0;
  private recoilTime = 0;
  private idlePhase: number;
  private eliminated = false;

  constructor(config: CharacterRigConfig) {
    this.roleId = config.roleId;
    this.idlePhase = Math.random() * Math.PI * 2;

    this.root.scale.setScalar(1.24);

    // Planted comic ground contact shadow disc
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.44, 18),
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    this.root.add(shadow);

    this.root.add(this.bodyGroup);

    // Procedural face texture (256x256)
    this.faceCanvas = document.createElement("canvas");
    this.faceCanvas.width = 256;
    this.faceCanvas.height = 256;
    const ctx = this.faceCanvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable for CharacterRig");
    this.faceCtx = ctx;
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.colorSpace = THREE.SRGBColorSpace;

    this.buildGeometry(config);
    this.redrawFace(config.skinColor, config.accessory.includes("glasses"), false);
  }

  private skinHex = "#e8be9e";
  private hasGlasses = false;

  private buildGeometry(cfg: CharacterRigConfig): void {
    this.skinHex = cfg.skinColor;
    this.hasGlasses = cfg.accessory.includes("glasses");

    const jacketMat = createToonMaterial(cfg.primaryColor);
    const accentMat = createToonMaterial(cfg.accentColor);
    const skinMat = createToonMaterial(cfg.skinColor);
    const pantsMat = createToonMaterial("#1e293b");
    const shoeMat = createToonMaterial("#f8fafc");

    // Legs & sneakers
    for (const side of [-0.15, 0.15]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.56, 8), pantsMat);
      leg.position.set(side, 0.3, 0);
      addInkOutline(leg, 1.07);
      this.bodyGroup.add(leg);

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), shoeMat);
      shoe.position.set(side, 0.05, 0.05);
      addInkOutline(shoe, 1.08);
      this.bodyGroup.add(shoe);
    }

    // Chunky jacket torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.42, 6, 12), jacketMat);
    torso.position.set(0, 0.88, 0);
    addInkOutline(torso, 1.055);
    this.bodyGroup.add(torso);

    // Collar/stripe detail
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.295, 0.1, 12), accentMat);
    stripe.position.set(0, 0.94, 0);
    this.bodyGroup.add(stripe);

    // Arms
    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 4, 8), jacketMat);
    leftArm.position.set(-0.37, 0.86, 0);
    leftArm.rotation.z = cfg.accessory === "crossed_arms" ? -0.55 : 0.22;
    addInkOutline(leftArm, 1.08);
    this.bodyGroup.add(leftArm);

    this.racquetArm = new THREE.Group();
    this.racquetArm.position.set(0.37, 1.02, 0);
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 4, 8), jacketMat);
    rightArm.position.set(0, -0.16, 0);
    rightArm.rotation.z = cfg.accessory === "crossed_arms" ? 0.55 : -0.22;
    addInkOutline(rightArm, 1.08);
    this.racquetArm.add(rightArm);
    this.bodyGroup.add(this.racquetArm);

    // Distinct accessories
    if (cfg.accessory.includes("racquet")) {
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6),
        createToonMaterial("#0f172a"),
      );
      handle.position.set(0.08, -0.34, 0.22);
      handle.rotation.x = Math.PI * 0.42;
      const hoop = new THREE.Mesh(
        new THREE.TorusGeometry(0.18, 0.024, 6, 16),
        createToonMaterial("#334155"),
      );
      hoop.position.set(0.08, -0.4, 0.54);
      hoop.rotation.x = Math.PI * 0.42;
      this.racquetArm.add(handle, hoop);
    } else if (cfg.accessory === "clipboard" || cfg.accessory.includes("rulebook")) {
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.32, 0.03),
        createToonMaterial(cfg.accessory === "clipboard" ? "#b45309" : "#f8fafc"),
      );
      board.position.set(0.06, -0.26, 0.22);
      board.rotation.x = -0.5;
      addInkOutline(board, 1.08);
      this.racquetArm.add(board);
    }

    // Bobble-proportioned cartoon head
    this.headGroup.position.set(0, 1.5, 0);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), skinMat);
    addInkOutline(headMesh, 1.06);
    this.headGroup.add(headMesh);

    // Front face decal plane curving gently onto the front (+Z) of the head
    const facePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.42),
      new THREE.MeshBasicMaterial({ map: this.faceTexture, transparent: true }),
    );
    facePlane.position.set(0, 0, 0.295);
    this.headGroup.add(facePlane);

    // Hair / Headwear
    if (cfg.hat === "propeller_beanie") {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.315, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        createToonMaterial("#ef4444"),
      );
      cap.position.y = 0.03;
      addInkOutline(cap, 1.05);
      this.headGroup.add(cap);

      // White Beanie overlay for Bilateral Ceasefire
      this.whiteBeanieMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.33, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        createToonMaterial("#ffffff"),
      );
      this.whiteBeanieMesh.position.y = 0.03;
      this.whiteBeanieMesh.visible = false;
      addInkOutline(this.whiteBeanieMesh, 1.05);
      this.headGroup.add(this.whiteBeanieMesh);

      const propGroup = new THREE.Group();
      propGroup.position.set(0, 0.37, 0);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.02, 0.07),
        createToonMaterial("#facc15"),
      );
      addInkOutline(blade, 1.08);
      propGroup.add(blade);
      this.headGroup.add(propGroup);
      this.propellerMesh = propGroup;
    } else if (cfg.hat.includes("beanie") || cfg.hat.includes("watchcap")) {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
        createToonMaterial(cfg.hat === "oversized_beanie_duo" ? "#f59e0b" : "#334155"),
      );
      cap.position.y = 0.04;
      addInkOutline(cap, 1.06);
      this.headGroup.add(cap);

      // REDCHI's silent twin partner standing shoulder-to-shoulder
      if (cfg.hat === "oversized_beanie_duo") {
        const twin = new THREE.Group();
        twin.position.set(0.58, -1.5, -0.08);
        twin.scale.setScalar(0.86);
        const twinTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.38, 6, 10), jacketMat);
        twinTorso.position.y = 0.85;
        addInkOutline(twinTorso, 1.06);
        const twinHead = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skinMat);
        twinHead.position.y = 1.44;
        addInkOutline(twinHead, 1.06);
        const twinCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.29, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
          createToonMaterial("#d97706"),
        );
        twinCap.position.y = 1.48;
        addInkOutline(twinCap, 1.06);
        twin.add(twinTorso, twinHead, twinCap);
        this.headGroup.add(twin);
      }
    } else {
      // Hair silhouette
      const hairColor =
        cfg.hair === "crew_cut"
          ? "#3f2718"
          : cfg.hair === "messy_curls"
            ? "#1c1917"
            : "#27272a";
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(
          0.315,
          10,
          8,
          0,
          Math.PI * 2,
          0,
          cfg.hair === "crew_cut" ? Math.PI * 0.42 : Math.PI * 0.56,
        ),
        createToonMaterial(hairColor),
      );
      hair.position.y = 0.05;
      addInkOutline(hair, 1.05);
      this.headGroup.add(hair);
    }

    this.bodyGroup.add(this.headGroup);
  }

  public setMood(mood: CharacterMood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.redrawFace(this.skinHex, this.hasGlasses, false);
  }

  public setWhiteBeanie(active: boolean): void {
    if (this.whiteBeanieMesh) {
      this.whiteBeanieMesh.visible = active;
    }
  }

  public triggerSpeak(durationMs = 2400): void {
    this.speakingUntil = performance.now() + durationMs;
  }

  public triggerRecoil(): void {
    this.recoilTime = 0.45;
  }

  public setEliminated(eliminated: boolean): void {
    this.eliminated = eliminated;
    this.bodyGroup.rotation.x = eliminated ? -Math.PI * 0.45 : 0;
    this.bodyGroup.position.y = eliminated ? 0.25 : 0;
  }

  public getHeadWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.headGroup.getWorldPosition(target);
    target.y += 0.56;
    return target;
  }

  public update(dt: number, windSpeed: number): void {
    if (this.eliminated) return;

    this.idlePhase += dt * (this.mood === "UNHINGED" ? 9.5 : 3.2);
    const bounce = Math.sin(this.idlePhase) * (this.mood === "UNHINGED" ? 0.06 : 0.025);
    this.bodyGroup.position.y = Math.max(0, bounce);
    this.bodyGroup.scale.set(1 - bounce * 0.4, 1 + bounce * 0.7, 1 - bounce * 0.4);

    if (this.recoilTime > 0) {
      this.recoilTime = Math.max(0, this.recoilTime - dt);
      this.bodyGroup.rotation.z = Math.sin(this.recoilTime * 35) * 0.28;
    } else {
      this.bodyGroup.rotation.z = 0;
    }

    if (this.racquetArm) {
      this.racquetArm.rotation.x =
        this.mood === "INDIGNANT" || this.mood === "UNHINGED"
          ? Math.sin(this.idlePhase * 1.8) * 0.45 - 0.3
          : Math.sin(this.idlePhase * 0.7) * 0.12;
    }

    if (this.propellerMesh) {
      this.propellerMesh.rotation.y += dt * (4 + windSpeed * 2.2);
    }

    // Lip-flap while speaking
    const now = performance.now();
    if (now < this.speakingUntil) {
      const mouthOpen = Math.floor(now / 110) % 2 === 0;
      this.redrawFace(this.skinHex, this.hasGlasses, mouthOpen);
    }
  }

  private redrawFace(skinColor: string, glasses: boolean, mouthOpen: boolean): void {
    const ctx = this.faceCtx;
    ctx.clearRect(0, 0, 256, 256);

    // Subtle cheek blush when indignant/unhinged
    if (this.mood === "INDIGNANT" || this.mood === "UNHINGED") {
      ctx.fillStyle = "rgba(239, 68, 68, 0.28)";
      ctx.beginPath();
      ctx.arc(64, 154, 24, 0, Math.PI * 2);
      ctx.arc(192, 154, 24, 0, Math.PI * 2);
      ctx.fill();
    }

    // Eyes
    ctx.fillStyle = "#111827";
    const eyeRadius = this.mood === "UNHINGED" ? 16 : 12;
    ctx.beginPath();
    ctx.arc(88, 114, eyeRadius, 0, Math.PI * 2);
    ctx.arc(168, 114, eyeRadius, 0, Math.PI * 2);
    ctx.fill();

    // Eye highlights (tiny pupils when unhinged)
    ctx.fillStyle = "#ffffff";
    if (this.mood === "UNHINGED") {
      ctx.beginPath();
      ctx.arc(88, 114, 11, 0, Math.PI * 2);
      ctx.arc(168, 114, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#111827";
      ctx.beginPath();
      ctx.arc(88, 114, 4.5, 0, Math.PI * 2);
      ctx.arc(168, 114, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(84, 109, 4, 0, Math.PI * 2);
      ctx.arc(164, 109, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crooked glasses for J.J. Penn / Rohan
    if (glasses) {
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 7;
      ctx.save();
      ctx.rotate(this.mood === "INDIGNANT" ? 0.08 : 0.03);
      ctx.strokeRect(56, 86, 60, 48);
      ctx.strokeRect(140, 88, 60, 48);
      ctx.beginPath();
      ctx.moveTo(116, 110);
      ctx.lineTo(140, 110);
      ctx.stroke();
      ctx.restore();
    }

    // Eyebrows driven by mood
    ctx.strokeStyle = "#181d2b";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (this.mood === "SMUG") {
      ctx.moveTo(64, 84);
      ctx.lineTo(108, 88);
      ctx.moveTo(148, 86);
      ctx.lineTo(192, 74);
    } else if (this.mood === "ANXIOUS") {
      ctx.moveTo(62, 92);
      ctx.lineTo(108, 76);
      ctx.moveTo(148, 76);
      ctx.lineTo(194, 92);
    } else {
      // INDIGNANT / UNHINGED sharp V brows
      ctx.moveTo(62, 72);
      ctx.lineTo(112, 96);
      ctx.moveTo(194, 72);
      ctx.lineTo(144, 96);
    }
    ctx.stroke();

    // Sweat drop (ANXIOUS) or throbbing anger cross-vein (UNHINGED)
    if (this.mood === "ANXIOUS") {
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.moveTo(212, 62);
      ctx.quadraticCurveTo(228, 92, 212, 102);
      ctx.quadraticCurveTo(196, 92, 212, 62);
      ctx.fill();
    } else if (this.mood === "UNHINGED") {
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(196, 52);
      ctx.lineTo(208, 64);
      ctx.lineTo(220, 52);
      ctx.moveTo(196, 76);
      ctx.lineTo(208, 64);
      ctx.lineTo(220, 76);
      ctx.stroke();
    }

    // Mouth
    ctx.strokeStyle = "#181d2b";
    ctx.lineWidth = 8;
    ctx.fillStyle = "#7f1d1d";
    ctx.beginPath();
    if (mouthOpen) {
      ctx.ellipse(128, 178, 28, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (this.mood === "SMUG") {
      ctx.moveTo(96, 176);
      ctx.quadraticCurveTo(132, 192, 166, 164);
      ctx.stroke();
    } else if (this.mood === "ANXIOUS") {
      ctx.moveTo(96, 182);
      ctx.quadraticCurveTo(112, 172, 128, 182);
      ctx.quadraticCurveTo(144, 192, 160, 182);
      ctx.stroke();
    } else {
      // Shouting open grit
      ctx.roundRect(92, 162, 72, 30, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(98, 166, 60, 8);
    }

    // Subtle skin edge blend helper (keeps unused param satisfied cleanly)
    void skinColor;
    this.faceTexture.needsUpdate = true;
  }
}
