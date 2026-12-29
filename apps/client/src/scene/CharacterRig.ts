// apps/client/src/scene/CharacterRig.ts

import type { CharacterAppearance } from "@shared/types/theme";
import type { CharacterMood } from "@shared/types/state";
import * as THREE from "three";
import { CharacterFace, type Expression } from "./CharacterFace";
import { MeshKit } from "./MeshKit";
import { createToonMaterial, getOutlineMaterial } from "./ToonMaterials";

/** One-off performances. Loops (idle, run, argue, sit) are driven by state. */
export type RigAction =
  | "swing"
  | "throw"
  | "flinch"
  | "bodyhit"
  | "cheer"
  | "despair"
  | "stomp"
  | "point"
  | "leap";

const ACTION_SECONDS: Record<RigAction, number> = {
  swing: 0.75,
  throw: 0.4,
  flinch: 0.7,
  bodyhit: 1.4,
  cheer: 1.5,
  despair: 1.9,
  stomp: 1.3,
  point: 1.6,
  leap: 0.9,
};

const ACTION_FACE: Partial<Record<RigAction, Expression>> = {
  flinch: "shock",
  bodyhit: "pain",
  cheer: "joy",
  despair: "worried",
  stomp: "rage",
  point: "angry",
  leap: "shock",
};

const MOOD_FACE: Record<CharacterMood, Expression> = {
  SMUG: "smug",
  ANXIOUS: "worried",
  INDIGNANT: "angry",
  UNHINGED: "rage",
};

const HEAD_R = 0.36;

/** Joint angles in radians; every frame the rig eases toward one of these. */
interface Pose {
  hipY: number;
  leanX: number;
  leanZ: number;
  twist: number;
  headX: number;
  headZ: number;
  armLX: number;
  armLZ: number;
  elbowL: number;
  armRX: number;
  armRZ: number;
  elbowR: number;
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
}

const REST: Pose = {
  hipY: 0,
  leanX: 0.03,
  leanZ: 0,
  twist: 0,
  headX: 0,
  headZ: 0,
  armLX: 0.05,
  armLZ: 0.16,
  elbowL: -0.35,
  armRX: 0.05,
  armRZ: -0.16,
  elbowR: -0.45,
  legL: 0,
  legR: 0,
  kneeL: 0,
  kneeR: 0,
};

export interface CharacterRigOptions {
  readonly appearance: CharacterAppearance;
  readonly seated?: boolean;
  readonly scale?: number;
}

export class CharacterRig {
  public readonly root = new THREE.Group();
  /** Where the scene wants this kid to be; they run there on their own legs. */
  public readonly goal = new THREE.Vector3();

  private readonly look: CharacterAppearance;
  private seated: boolean;
  private readonly body = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly shoulderL = new THREE.Group();
  private readonly shoulderR = new THREE.Group();
  private readonly elbowL = new THREE.Group();
  private readonly elbowR = new THREE.Group();
  private readonly hipL = new THREE.Group();
  private readonly hipR = new THREE.Group();
  private readonly kneeL = new THREE.Group();
  private readonly kneeR = new THREE.Group();
  private readonly face: CharacterFace;
  private readonly stars = new THREE.Group();
  private propeller: THREE.Group | null = null;
  private capMaterial: THREE.MeshToonMaterial | null = null;

  private readonly pose: Pose = { ...REST };
  private mood: CharacterMood = "SMUG";
  private action: RigAction | null = null;
  private actionAge = 0;
  private arguing = false;
  private eliminated = false;
  private feelingFace = false;
  private speakingUntil = 0;
  private time = Math.random() * 10;
  private nextBlink = Math.random() * 3;
  private blinkLeft = 0;
  private runPhase = 0;
  private facing = 0;
  private restFacing = 0;
  private readonly gazeTarget = new THREE.Vector3();
  private gazeUntil = 0;
  private hasGaze = false;
  private headYaw = 0;
  private headPitch = 0;

  constructor(opts: CharacterRigOptions) {
    this.look = opts.appearance;
    this.seated = opts.seated ?? false;
    this.root.scale.setScalar((opts.scale ?? 1.42) * this.look.height);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.46, 18),
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    this.root.add(shadow, this.body);

    this.face = new CharacterFace(HEAD_R, {
      eyebrows: this.look.eyebrows,
      glasses: this.look.glasses,
      browColor: this.look.hairColor,
    });
    this.buildBody();
    this.buildHead();
    this.buildStars();
    this.face.draw("smug", false, 0, 0, 0);
  }

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  private get girth(): { torso: number; limb: number; shoulder: number } {
    switch (this.look.build) {
      case "slight":
        return { torso: 0.86, limb: 0.84, shoulder: 0.27 };
      case "stocky":
        return { torso: 1.34, limb: 1.14, shoulder: 0.38 };
      case "muscular":
        return { torso: 1.16, limb: 1.5, shoulder: 0.42 };
      default:
        return { torso: 1, limb: 1, shoulder: 0.31 };
    }
  }

  private buildBody(): void {
    const { torso: tg, limb: lg, shoulder: sw } = this.girth;
    const { top, trim, pants, skin } = this.look;
    const hipY = 0.52;

    // Pelvis and torso
    this.torso.position.y = hipY;
    const kit = new MeshKit();
    const belly = this.look.build === "stocky" ? 1.1 : 1;
    kit
      .add(new THREE.SphereGeometry(0.235, 16, 12), pants, {
        at: [0, 0.02, 0],
        scale: [tg, 0.72, tg * 0.86],
      })
      .add(new THREE.CapsuleGeometry(0.235, 0.24, 6, 16), top, {
        at: [0, 0.27, 0],
        scale: [tg, 1, tg * 0.84 * belly],
      })
      // Zip, collar and hem in the trim colour
      .add(new THREE.BoxGeometry(0.035, 0.4, 0.02), trim, {
        at: [0, 0.27, 0.198 * tg * belly],
        ink: 0,
      })
      .add(new THREE.TorusGeometry(0.115, 0.042, 8, 16), trim, {
        at: [0, 0.545, 0.01],
        rot: [Math.PI / 2 - 0.15, 0, 0],
        ink: 0.014,
      })
      .add(new THREE.CylinderGeometry(0.075, 0.085, 0.12, 10), skin, { at: [0, 0.57, 0] });
    if (this.look.build === "muscular") {
      // Traps and deltoids that no twelve-year-old should have
      for (const side of [-1, 1]) {
        kit
          .add(new THREE.SphereGeometry(0.15, 12, 10), top, { at: [side * 0.34, 0.45, 0] })
          .add(new THREE.SphereGeometry(0.13, 10, 8), top, {
            at: [side * 0.15, 0.51, -0.03],
            scale: [1.2, 0.8, 1],
          });
      }
    }
    this.torso.add(kit.build());

    // Arms: +Z rotation lifts the left arm (at -X) outward, so sides mirror
    for (const side of [-1, 1] as const) {
      const shoulder = side < 0 ? this.shoulderL : this.shoulderR;
      const elbow = side < 0 ? this.elbowL : this.elbowR;
      shoulder.position.set(side * sw, 0.47, 0);
      shoulder.add(
        new MeshKit()
          .add(new THREE.CapsuleGeometry(0.075 * lg, 0.16, 5, 10), top, { at: [0, -0.11, 0] })
          .build(),
      );
      elbow.position.y = -0.24;
      elbow.add(
        new MeshKit()
          .add(new THREE.CapsuleGeometry(0.066 * lg, 0.13, 5, 10), top, { at: [0, -0.09, 0] })
          .add(new THREE.CylinderGeometry(0.075 * lg, 0.075 * lg, 0.04, 10), trim, {
            at: [0, -0.17, 0],
            ink: 0,
          })
          .add(new THREE.SphereGeometry(0.075, 10, 8), skin, { at: [0, -0.245, 0] })
          .build(),
      );
      shoulder.add(elbow);
      this.torso.add(shoulder);
    }
    this.addProp();

    // Legs
    for (const side of [-1, 1] as const) {
      const hip = side < 0 ? this.hipL : this.hipR;
      const knee = side < 0 ? this.kneeL : this.kneeR;
      hip.position.set(side * 0.115 * tg, hipY - 0.02, 0);
      const thigh = 0.085 * (this.look.build === "slight" ? 0.88 : 1 + (lg - 1) * 0.6);
      hip.add(
        new MeshKit()
          .add(new THREE.CapsuleGeometry(thigh, 0.13, 5, 10), pants, { at: [0, -0.1, 0] })
          .build(),
      );
      knee.position.y = -0.21;
      knee.add(
        new MeshKit()
          .add(new THREE.CapsuleGeometry(thigh * 0.86, 0.12, 5, 10), pants, { at: [0, -0.08, 0] })
          .add(new THREE.CapsuleGeometry(0.075, 0.13, 5, 10), "#f8fafc", {
            at: [0, -0.235, 0.055],
            rot: [Math.PI / 2, 0, 0],
          })
          .add(new THREE.BoxGeometry(0.155, 0.045, 0.31), trim, {
            at: [0, -0.288, 0.055],
            ink: 0.012,
          })
          .build(),
      );
      hip.add(knee);
      this.body.add(hip);
    }
    this.body.add(this.torso);
  }

  private addProp(): void {
    const kit = new MeshKit();
    switch (this.look.prop) {
      case "racquet":
        kit
          .add(new THREE.CylinderGeometry(0.022, 0.028, 0.34, 8), "#1f2937", { at: [0, 0, 0.12], rot: [Math.PI / 2, 0, 0] })
          .add(new THREE.TorusGeometry(0.17, 0.02, 8, 24), this.look.trim, {
            at: [0, 0, 0.5],
            rot: [Math.PI / 2, 0, 0],
            scale: [1, 1.25, 1],
          });
        for (let i = -3; i <= 3; i += 1) {
          const reach = Math.sqrt(1 - (i / 4) ** 2);
          kit
            .add(new THREE.BoxGeometry(0.006, 0.006, 0.42 * reach), "#e2e8f0", { at: [i * 0.042, 0, 0.5], ink: 0 })
            .add(new THREE.BoxGeometry(0.33 * reach, 0.006, 0.006), "#e2e8f0", { at: [0, 0, 0.5 + i * 0.052], ink: 0 });
        }
        break;
      case "clipboard":
        kit
          .add(new THREE.BoxGeometry(0.28, 0.02, 0.36), "#b45309", { at: [0.02, 0.02, 0.14] })
          .add(new THREE.BoxGeometry(0.23, 0.012, 0.29), "#f8fafc", { at: [0.02, 0.037, 0.15], ink: 0 })
          .add(new THREE.BoxGeometry(0.1, 0.03, 0.04), "#94a3b8", { at: [0.02, 0.045, 0.3], ink: 0.008 });
        break;
      case "binder":
        kit
          .add(new THREE.BoxGeometry(0.28, 0.09, 0.36), "#7f1d1d", { at: [0.02, 0.03, 0.14] })
          .add(new THREE.BoxGeometry(0.25, 0.06, 0.34), "#f8fafc", { at: [0.045, 0.03, 0.15], ink: 0 });
        break;
      case "microphone":
        kit
          .add(new THREE.CylinderGeometry(0.02, 0.026, 0.2, 8), "#1f2937", { at: [0, 0.03, 0.03], rot: [0.5, 0, 0] })
          .add(new THREE.SphereGeometry(0.05, 10, 8), "#94a3b8", { at: [0, 0.14, 0.09] });
        break;
      case "cup":
        kit.add(new THREE.CylinderGeometry(0.065, 0.05, 0.17, 12), "#e0f2fe", { at: [0, 0.03, 0.08] });
        break;
      default:
        return;
    }
    const prop = kit.build();
    prop.position.y = -0.27;
    this.elbowR.add(prop);
  }

  private buildHead(): void {
    const { skin, hair, hairColor } = this.look;
    this.head.position.y = 0.92;
    this.head.add(
      new MeshKit()
        .add(new THREE.SphereGeometry(HEAD_R, 24, 18), skin)
        .add(new THREE.SphereGeometry(0.075, 10, 8), skin, { at: [-HEAD_R, -0.03, 0], scale: [0.6, 1, 0.8] })
        .add(new THREE.SphereGeometry(0.075, 10, 8), skin, { at: [HEAD_R, -0.03, 0], scale: [0.6, 1, 0.8] })
        .add(new THREE.SphereGeometry(0.042, 10, 8), skin, { at: [0, -0.055, HEAD_R * 1.03], ink: 0.01 })
        .build(),
      this.face.mesh,
    );

    const hat = this.look.headgear;
    const covered = hat === "beanie" || hat === "propeller_beanie";
    const kit = new MeshKit();
    const cap = (r: number, arc: number, tilt: number, color: string): void => {
      kit.add(new THREE.SphereGeometry(r, 22, 12, 0, Math.PI * 2, 0, Math.PI * arc), color, {
        rot: [tilt, 0, 0],
        at: [0, 0.015, 0],
      });
    };

    if (covered) {
      // Just the sides and back showing under the hat
      kit.add(
        new THREE.SphereGeometry(HEAD_R * 1.045, 20, 10, Math.PI * 0.93, Math.PI * 1.14, Math.PI * 0.35, Math.PI * 0.3),
        hairColor,
      );
    } else if (hair === "buzz") {
      cap(HEAD_R * 1.03, 0.44, -0.5, hairColor);
    } else if (hair === "bob") {
      cap(HEAD_R * 1.09, 0.46, -0.35, hairColor);
      kit.add(
        new THREE.SphereGeometry(HEAD_R * 1.12, 22, 12, Math.PI * 0.9, Math.PI * 1.2, Math.PI * 0.3, Math.PI * 0.42),
        hairColor,
      );
    } else {
      cap(HEAD_R * 1.07, 0.5, -0.52, hairColor);
    }

    if (!covered && hat !== "yachting_cap") {
      if (hair === "short") {
        for (const [x, rz] of [[-0.12, 0.5], [0.02, 0.2], [0.15, -0.25]] as const) {
          kit.add(new THREE.ConeGeometry(0.085, 0.2, 8), hairColor, {
            at: [x, 0.31, 0.19],
            rot: [0.95, 0, rz],
            ink: 0.014,
          });
        }
      } else if (hair === "part") {
        kit
          .add(new THREE.SphereGeometry(0.17, 14, 10), hairColor, { at: [0.09, 0.31, 0.14], scale: [1.45, 0.6, 1] })
          .add(new THREE.SphereGeometry(0.1, 12, 8), hairColor, { at: [-0.2, 0.27, 0.13], scale: [1, 0.7, 1.1] });
      } else if (hair === "shaggy") {
        // Flat locks lying against the forehead and over the ears
        for (let i = 0; i < 11; i += 1) {
          const a = (i / 10 - 0.5) * 3.9;
          const long = Math.abs(a) > 1.1 ? 0.3 : i % 2 ? 0.2 : 0.15;
          const lock = new THREE.ConeGeometry(0.085, long, 7);
          lock.scale(1, 1, 0.45);
          lock.rotateZ((i % 3 - 1) * 0.22);
          lock.rotateX(Math.PI - 0.22);
          lock.rotateY(a);
          kit.add(lock, hairColor, {
            at: [Math.sin(a) * 0.325, 0.235 - long / 2, Math.cos(a) * 0.325],
            ink: 0.01,
          });
        }
      } else if (hair === "curls") {
        for (let i = 0; i < 22; i += 1) {
          const y = 1 - (i / 21) * 0.82;
          const r = Math.sqrt(Math.max(0, 1 - y * y));
          const a = i * 2.399;
          const z = Math.sin(a) * r;
          if (y < 0.62 && z > 0.45) continue;
          kit.add(new THREE.SphereGeometry(0.1, 8, 7), hairColor, {
            at: [Math.cos(a) * r * 0.36, y * 0.37 + 0.02, z * 0.36],
            ink: 0.012,
          });
        }
      }
    }
    if (hair === "cowlicks") {
      // Two tufts that stand up like horns, cap or no cap
      const spread = hat === "yachting_cap" ? 0.33 : 0.2;
      const lift = hat === "yachting_cap" ? 0.14 : 0.36;
      for (const side of [-1, 1]) {
        kit.add(new THREE.ConeGeometry(0.07, 0.24, 8), hairColor, {
          at: [side * spread, lift, 0.06],
          rot: [0.1, 0, -side * (hat === "yachting_cap" ? 0.95 : 0.35)],
          ink: 0.014,
        });
      }
    }
    this.head.add(kit.build());
    this.buildHeadgear();
    this.torso.add(this.head);
  }

  private buildHeadgear(): void {
    const { headgear, headgearColor } = this.look;
    if (headgear === "beanie" || headgear === "propeller_beanie") {
      this.capMaterial = createToonMaterial(headgearColor);
      const shell = new THREE.SphereGeometry(HEAD_R * 1.1, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.45);
      const dome = new THREE.Mesh(shell, this.capMaterial);
      dome.rotation.x = -0.28;
      dome.position.y = 0.035;
      dome.castShadow = true;
      const ink = new THREE.Mesh(shell, getOutlineMaterial());
      ink.scale.setScalar(1.045);
      dome.add(ink);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(HEAD_R * 1.07, 0.036, 8, 28), this.capMaterial);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.055;
      dome.add(rim);
      this.head.add(dome);

      if (headgear === "propeller_beanie") {
        this.propeller = new MeshKit()
          .add(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 6), "#1f2937", { at: [0, -0.03, 0], ink: 0 })
          .add(new THREE.BoxGeometry(0.24, 0.018, 0.075), "#facc15", { at: [0.13, 0.02, 0], rot: [0.35, 0, 0], ink: 0.012 })
          .add(new THREE.BoxGeometry(0.24, 0.018, 0.075), "#ef4444", { at: [-0.13, 0.02, 0], rot: [-0.35, 0, 0], ink: 0.012 })
          .build();
        this.propeller.position.set(0, 0.47, -0.1);
        this.head.add(this.propeller);
      }
    } else if (headgear === "yachting_cap") {
      const cap = new MeshKit()
        .add(new THREE.CylinderGeometry(0.4, 0.31, 0.16, 22), headgearColor, { at: [0, 0.35, -0.03] })
        .add(new THREE.CylinderGeometry(0.325, 0.325, 0.08, 22), "#0f172a", { at: [0, 0.25, -0.02], ink: 0 })
        .add(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 20), "#0f172a", { at: [0, 0.22, 0.21], rot: [0.22, 0, 0], scale: [1.1, 1, 0.8] })
        .add(new THREE.SphereGeometry(0.045, 10, 8), "#facc15", { at: [0, 0.29, 0.31], ink: 0.01 })
        .build();
      cap.rotation.set(-0.1, 0, 0.09);
      this.head.add(cap);
    } else if (headgear === "headset") {
      this.head.add(
        new MeshKit()
          .add(new THREE.TorusGeometry(HEAD_R * 1.13, 0.026, 8, 24, Math.PI), headgearColor)
          .add(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 14), headgearColor, { at: [-0.4, -0.02, 0], rot: [0, 0, Math.PI / 2] })
          .add(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 14), headgearColor, { at: [0.4, -0.02, 0], rot: [0, 0, Math.PI / 2] })
          .build(),
      );
    }
  }

  private buildStars(): void {
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2;
      const star = new MeshKit()
        .add(new THREE.OctahedronGeometry(0.075), "#facc15", { ink: 0.018 })
        .build(false);
      star.position.set(Math.cos(a) * 0.42, 0.5, Math.sin(a) * 0.42);
      this.stars.add(star);
    }
    this.stars.visible = false;
    this.head.add(this.stars);
  }

  // -------------------------------------------------------------------------
  // Direction from the scene
  // -------------------------------------------------------------------------

  /** Puts the kid somewhere instantly, facing a point, and makes that their rest spot. */
  public placeAt(x: number, y: number, z: number, faceX: number, faceZ: number): void {
    this.root.position.set(x, y, z);
    this.goal.set(x, y, z);
    this.faceRestToward(faceX, faceZ);
    this.facing = this.restFacing;
    this.root.rotation.y = this.facing;
  }

  public faceRestToward(x: number, z: number): void {
    this.restFacing = Math.atan2(x - this.goal.x, z - this.goal.z);
  }

  public setMood(mood: CharacterMood): void {
    this.mood = mood;
  }

  public setHeadgearColor(color: string | null): void {
    this.capMaterial?.color.set(color ?? this.look.headgearColor);
  }

  public setSeated(on: boolean): void {
    this.seated = on;
  }

  public setArguing(on: boolean): void {
    this.arguing = on;
  }

  /** One hand to the cheek, checking what his own face is doing. */
  public setFeelingFace(on: boolean): void {
    this.feelingFace = on;
  }

  public setEliminated(on: boolean): void {
    this.eliminated = on;
    this.stars.visible = on;
  }

  public play(action: RigAction): void {
    if (this.eliminated) return;
    // A hit interrupts anything; nothing interrupts a hit
    if (this.action === "bodyhit" && action !== "bodyhit") return;
    this.action = action;
    this.actionAge = 0;
  }

  public speak(durationMs = 2400): void {
    this.speakingUntil = performance.now() + durationMs;
  }

  public lookAt(point: THREE.Vector3, seconds = 1): void {
    this.gazeTarget.copy(point);
    this.gazeUntil = this.time + seconds;
    this.hasGaze = true;
  }

  /** Bolts an object onto the head, for the kid who ends up wearing a monitor. */
  public wearOnHead(object: THREE.Object3D): void {
    this.head.add(object);
  }

  public takeOffHead(object: THREE.Object3D): void {
    this.head.remove(object);
  }

  public getHeadWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.head.getWorldPosition(target);
    target.y += 0.42 * this.root.scale.y;
    return target;
  }

  public getForward(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.sin(this.facing), 0, Math.cos(this.facing));
  }

  public reset(): void {
    this.action = null;
    this.arguing = false;
    this.feelingFace = false;
    this.speakingUntil = 0;
    this.hasGaze = false;
    this.setEliminated(false);
    this.setMood("SMUG");
    this.setHeadgearColor(null);
    Object.assign(this.pose, REST);
  }

  // -------------------------------------------------------------------------
  // Per-frame performance
  // -------------------------------------------------------------------------

  public update(dt: number, windSpeed: number): void {
    this.time += dt;
    const speed = this.seated || this.eliminated ? 0 : this.runTowardGoal(dt);
    if (this.action) {
      this.actionAge += dt;
      if (this.actionAge >= ACTION_SECONDS[this.action]) this.action = null;
    }

    const target = this.eliminated
      ? this.floorPose()
      : this.seated
        ? this.seatedPose()
        : this.standingPose(speed);
    const ease = 1 - Math.exp(-dt * (this.action === "swing" || this.action === "throw" ? 26 : 13));
    const p = this.pose;
    for (const k of Object.keys(p) as (keyof Pose)[]) p[k] += (target[k] - p[k]) * ease;
    this.applyPose();
    this.updateHeadAndFace(dt);

    if (this.propeller) this.propeller.rotation.y += dt * (3 + windSpeed * 2.4);
    if (this.stars.visible) this.stars.rotation.y += dt * 3.5;
  }

  private runTowardGoal(dt: number): number {
    const pos = this.root.position;
    const dx = this.goal.x - pos.x;
    const dz = this.goal.z - pos.z;
    const dist = Math.hypot(dx, dz);
    let speed = 0;
    let wanted = this.restFacing;
    if (dist > 0.06) {
      speed = Math.min(8.5, dist * 7);
      const step = Math.min(dist, speed * dt);
      pos.x += (dx / dist) * step;
      pos.z += (dz / dist) * step;
      if (dist > 0.3) wanted = Math.atan2(dx, dz);
    }
    let turn = wanted - this.facing;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.facing += turn * (1 - Math.exp(-dt * 11));
    this.root.rotation.y = this.facing;
    this.runPhase += dt * (4 + speed * 2.1);
    return speed;
  }

  private standingPose(speed: number): Pose {
    const t = this.time;
    const jitter = this.mood === "UNHINGED" ? 1 : 0;
    const out: Pose = { ...REST };

    if (speed > 0.5) {
      const amp = Math.min(1, speed / 5);
      const swing = Math.sin(this.runPhase);
      out.leanX = 0.24 * amp;
      out.legL = -swing * 0.95 * amp;
      out.legR = swing * 0.95 * amp;
      out.kneeL = Math.max(0, Math.cos(this.runPhase)) * 1.2 * amp;
      out.kneeR = Math.max(0, -Math.cos(this.runPhase)) * 1.2 * amp;
      out.armLX = swing * 0.9 * amp;
      out.armRX = -swing * 0.9 * amp;
      out.elbowL = -1.25;
      out.elbowR = -1.25;
      out.hipY = Math.abs(Math.cos(this.runPhase)) * 0.06 * amp;
    } else {
      // Shivering, shifting weight, and breathing
      const sway = Math.sin(t * 1.3);
      out.hipY = Math.sin(t * (2.6 + jitter * 9)) * (0.006 + jitter * 0.012);
      out.leanZ = sway * 0.035;
      out.legL = -0.04;
      out.legR = 0.04;
      out.armLX += Math.sin(t * 1.7) * 0.06;
      out.armRX += Math.sin(t * 1.7 + 1) * 0.06;
      if (this.mood === "ANXIOUS") {
        out.leanX = 0.12;
        out.elbowL = -1.5;
        out.armLX = -0.35;
        out.armLZ = -0.15;
      } else if (this.mood === "INDIGNANT") {
        out.armLZ = 0.5;
        out.elbowL = -1.35;
        out.leanX = 0.1;
      } else if (this.mood === "UNHINGED") {
        out.leanX = 0.2;
        out.armLX = -0.5 + Math.sin(t * 13) * 0.12;
        out.armLZ = 0.45;
        out.elbowL = -1.5;
      } else {
        out.leanX = -0.05;
        out.twist = sway * 0.06;
      }
      if (this.arguing) {
        const beat = Math.sin(t * 9);
        out.leanX = 0.24 + beat * 0.05;
        out.armLX = -1.35 + beat * 0.4;
        out.elbowL = -0.35;
        out.armRX = -0.75 - Math.sin(t * 7 + 1) * 0.45;
        out.elbowR = -0.9;
        out.armRZ = -0.45;
        out.headX = 0.08 * beat;
      }
    }
    return this.withAction(out);
  }

  private seatedPose(): Pose {
    const t = this.time;
    const out: Pose = {
      ...REST,
      hipY: -0.2,
      legL: -1.5,
      legR: -1.5,
      kneeL: 1.45,
      kneeR: 1.45,
      leanX: -0.12 + Math.sin(t * 1.4) * 0.02,
      armLX: -0.55,
      elbowL: -0.75,
      armRX: -0.5,
      elbowR: -1.1,
    };
    if (this.look.prop === "microphone") {
      out.armRX = -1.05;
      out.elbowR = -1.85;
      out.armRZ = 0.15;
    }
    if (this.arguing) {
      out.leanX = 0.3;
      out.headX = -0.1;
    }
    if (this.feelingFace) {
      out.leanX = 0.06;
      out.armLX = -1.25;
      out.armLZ = -0.22;
      out.elbowL = -2.05;
    }
    return this.withAction(out);
  }

  private floorPose(): Pose {
    const t = this.time;
    return {
      ...REST,
      hipY: -0.4,
      legL: -1.45,
      legR: -1.25,
      kneeL: 0.2,
      kneeR: 0.5,
      leanX: -0.22,
      leanZ: Math.sin(t * 1.8) * 0.12,
      armLX: 0.7,
      armLZ: 0.5,
      elbowL: -0.1,
      armRX: 0.7,
      armRZ: -0.5,
      elbowR: -0.1,
      headZ: Math.sin(t * 1.8 + 0.6) * 0.25,
    };
  }

  private withAction(out: Pose): Pose {
    if (!this.action) return out;
    const total = ACTION_SECONDS[this.action];
    const k = this.actionAge / total;
    const hump = Math.sin(Math.min(1, k) * Math.PI);
    const quick = Math.sin(this.actionAge * 26);

    switch (this.action) {
      case "swing":
        // Low take-back, then up through the ball: a lob, not a smash
        if (k < 0.32) {
          out.armRX = 1.15;
          out.elbowR = -0.25;
          out.twist = -0.5;
          out.leanX = 0.2;
          out.hipY = -0.05;
        } else {
          out.armRX = -2.75;
          out.elbowR = -0.35;
          out.twist = 0.4;
          out.leanX = -0.2;
          out.hipY = 0.05;
          out.headX = -0.3;
        }
        out.armLX = -1.0;
        out.armLZ = 0.4;
        out.elbowL = -0.4;
        break;
      case "throw":
        out.armRX = k < 0.4 ? -2.7 : -0.7;
        out.elbowR = k < 0.4 ? -1.5 : -0.1;
        out.twist = k < 0.4 ? -0.6 : 0.5;
        out.leanX = k < 0.4 ? -0.1 : 0.32;
        break;
      case "flinch":
        out.leanX = -0.3 * hump;
        out.armLX = -1.6 * hump;
        out.armRX = -1.6 * hump;
        out.elbowL = -1.9;
        out.elbowR = -1.9;
        out.hipY -= 0.07 * hump;
        break;
      case "bodyhit":
        out.leanX = k < 0.2 ? -0.55 : 0.5;
        out.leanZ = quick * 0.1 * (1 - k);
        out.armLX = -0.6;
        out.armLZ = -0.3;
        out.elbowL = -1.6;
        out.armRX = -0.5;
        out.armRZ = 0.3;
        out.elbowR = -1.6;
        out.hipY = this.seated ? -0.2 : k < 0.2 ? 0.14 : -0.08;
        out.kneeL += 0.3;
        break;
      case "cheer":
        out.armLX = -2.9 + quick * 0.15;
        out.armRX = -2.9 - quick * 0.15;
        out.armLZ = 0.35;
        out.armRZ = -0.35;
        out.elbowL = -0.25;
        out.elbowR = -0.25;
        out.hipY = this.seated ? -0.17 : Math.abs(Math.sin(this.actionAge * 8)) * 0.2;
        out.headX = -0.2;
        break;
      case "despair":
        // Both hands on top of the head
        out.armLX = -2.5;
        out.armRX = -2.5;
        out.armLZ = -0.25;
        out.armRZ = 0.25;
        out.elbowL = -1.7;
        out.elbowR = -1.7;
        out.leanX = 0.22;
        out.leanZ = Math.sin(this.actionAge * 5) * 0.09;
        break;
      case "stomp":
        out.armLX = 0.25;
        out.armRX = 0.25;
        out.armLZ = 0.45;
        out.armRZ = -0.45;
        out.elbowL = -0.15;
        out.elbowR = -0.15;
        out.leanX = 0.3;
        if (!this.seated) {
          out.legL = -Math.max(0, Math.sin(this.actionAge * 13)) * 1.0;
          out.legR = -Math.max(0, -Math.sin(this.actionAge * 13)) * 1.0;
          out.kneeL = -out.legL;
          out.kneeR = -out.legR;
        }
        out.headZ = Math.sin(this.actionAge * 13) * 0.12;
        break;
      case "point":
        out.armLX = -1.5 + quick * 0.09;
        out.armLZ = 0.05;
        out.elbowL = -0.02;
        out.leanX = 0.28;
        out.armRZ = -0.5;
        out.elbowR = -1.4;
        break;
      case "leap":
        out.hipY = this.seated ? hump * 0.2 - 0.2 : hump * 0.38;
        out.armLX = -2.3 * hump;
        out.armRX = -2.3 * hump;
        out.armLZ = 0.6;
        out.armRZ = -0.6;
        break;
    }
    return out;
  }

  private applyPose(): void {
    const p = this.pose;
    this.body.position.y = p.hipY;
    this.torso.rotation.set(p.leanX, p.twist, p.leanZ);
    this.shoulderL.rotation.set(p.armLX, 0, -p.armLZ);
    this.shoulderR.rotation.set(p.armRX, 0, -p.armRZ);
    this.elbowL.rotation.x = p.elbowL;
    this.elbowR.rotation.x = p.elbowR;
    this.hipL.rotation.x = p.legL;
    this.hipR.rotation.x = p.legR;
    this.kneeL.rotation.x = p.kneeL;
    this.kneeR.rotation.x = p.kneeR;
  }

  private updateHeadAndFace(dt: number): void {
    // Head follows the gaze target, within what a neck allows
    let yaw = 0;
    let pitch = 0;
    if (this.hasGaze && this.time < this.gazeUntil && !this.eliminated) {
      const headY = this.root.position.y + 1.35 * this.root.scale.y;
      const dx = this.gazeTarget.x - this.root.position.x;
      const dz = this.gazeTarget.z - this.root.position.z;
      const flat = Math.hypot(dx, dz);
      const rel = Math.atan2(dx, dz) - this.facing;
      yaw = Math.atan2(Math.sin(rel), Math.cos(rel));
      pitch = Math.atan2(this.gazeTarget.y - headY, Math.max(0.5, flat));
    }
    const yawClamped = THREE.MathUtils.clamp(yaw, -1.1, 1.1);
    const pitchClamped = THREE.MathUtils.clamp(pitch, -0.55, 0.75);
    this.headYaw = THREE.MathUtils.damp(this.headYaw, yawClamped * 0.8, 9, dt);
    this.headPitch = THREE.MathUtils.damp(this.headPitch, pitchClamped * 0.8, 9, dt);
    this.head.rotation.set(
      this.pose.headX - this.headPitch - this.pose.leanX * 0.6,
      this.headYaw - this.pose.twist * 0.7,
      this.pose.headZ - this.pose.leanZ * 0.5,
    );

    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blinkLeft = 0.12;
      this.nextBlink = this.mood === "UNHINGED" ? 0.4 + Math.random() : 1.8 + Math.random() * 3.2;
    }
    this.blinkLeft -= dt;

    const speaking = performance.now() < this.speakingUntil;
    const mouth = speaking ? 0.35 + 0.65 * Math.abs(Math.sin(this.time * 15) * Math.sin(this.time * 5.3)) : 0;
    let expr: Expression = MOOD_FACE[this.mood];
    if (this.eliminated) expr = "dazed";
    else if (this.action && ACTION_FACE[this.action]) expr = ACTION_FACE[this.action]!;
    else if (this.feelingFace) expr = "neutral";
    else if (this.arguing && expr === "smug") expr = this.seated ? "neutral" : "angry";
    this.face.draw(
      expr,
      this.blinkLeft > 0,
      mouth,
      THREE.MathUtils.clamp((yaw - this.headYaw) * 2.2, -1, 1),
      THREE.MathUtils.clamp((pitch - this.headPitch) * 2.2, -1, 1),
    );
  }
}
