// apps/client/src/scene/CharacterFace.ts

import * as THREE from "three";

export const EXPRESSIONS = [
  "smug",
  "neutral",
  "worried",
  "angry",
  "rage",
  "shock",
  "joy",
  "pain",
  "dazed",
] as const;
export type Expression = (typeof EXPRESSIONS)[number];

interface FaceShape {
  /** Eye opening, 0 closed to 1.25 bulging. */
  readonly eye: number;
  readonly pupil: number;
  /** Brow height offset and inner-end drop (positive is angry), left then right. */
  readonly brows: readonly [number, number, number, number];
  readonly mouth: "smirk" | "flat" | "wobble" | "grit" | "shout" | "o" | "grin" | "wince";
  readonly blush: number;
  readonly sweat?: boolean;
  readonly vein?: boolean;
}

const SHAPES: Record<Expression, FaceShape> = {
  smug: { eye: 0.72, pupil: 1, brows: [2, 4, -14, 0], mouth: "smirk", blush: 0.1 },
  neutral: { eye: 0.92, pupil: 1, brows: [0, 0, 0, 0], mouth: "flat", blush: 0.1 },
  worried: { eye: 1.05, pupil: 0.85, brows: [-6, -13, -6, -13], mouth: "wobble", blush: 0.12, sweat: true },
  angry: { eye: 0.8, pupil: 0.95, brows: [8, 15, 8, 15], mouth: "grit", blush: 0.35 },
  rage: { eye: 1.25, pupil: 0.45, brows: [4, 22, 4, 22], mouth: "shout", blush: 0.55, vein: true },
  shock: { eye: 1.25, pupil: 0.55, brows: [-18, -4, -18, -4], mouth: "o", blush: 0.1 },
  joy: { eye: 0.18, pupil: 1, brows: [-10, -2, -10, -2], mouth: "grin", blush: 0.3 },
  pain: { eye: 0.1, pupil: 1, brows: [8, 14, 8, 14], mouth: "wince", blush: 0.4 },
  dazed: { eye: 1, pupil: 0, brows: [-6, -8, 2, 6], mouth: "wobble", blush: 0.2 },
};

const SIZE = 256;
const INK = "#1b1f2e";
const EYE_Y = 112;
const EYE_X = [88, 168] as const;

/** Draws a face onto a curved shell that hugs the front of a head sphere. */
export class CharacterFace {
  public readonly mesh: THREE.Mesh;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly eyebrows: boolean;
  private readonly glasses: boolean;
  private readonly browColor: string;
  private lastKey = "";

  constructor(
    headRadius: number,
    look: { readonly eyebrows: boolean; readonly glasses: boolean; readonly browColor: string },
  ) {
    this.eyebrows = look.eyebrows;
    this.glasses = look.glasses;
    this.browColor = look.browColor;

    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable for CharacterFace");
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const spread = Math.PI * 0.68;
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(
        headRadius * 1.02,
        20,
        16,
        Math.PI / 2 - spread / 2,
        spread,
        Math.PI * 0.5 - spread / 2,
        spread,
      ),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false }),
    );
    this.mesh.renderOrder = 2;
  }

  /**
   * @param gazeX  -1 (their right) to 1 (their left), screen-space when facing us
   * @param gazeY  -1 (down) to 1 (up)
   */
  public draw(expr: Expression, blink: boolean, mouthOpen: number, gazeX: number, gazeY: number): void {
    const gx = Math.round(gazeX * 4) / 4;
    const gy = Math.round(gazeY * 4) / 4;
    const mo = Math.round(mouthOpen * 3) / 3;
    const key = `${expr}|${blink ? 1 : 0}|${mo}|${gx}|${gy}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const s = SHAPES[expr];
    const c = this.ctx;
    c.clearRect(0, 0, SIZE, SIZE);
    c.lineCap = "round";
    c.lineJoin = "round";

    if (s.blush > 0) {
      for (const x of [58, 198]) {
        const g = c.createRadialGradient(x, 150, 2, x, 150, 28);
        g.addColorStop(0, `rgba(239, 68, 68, ${s.blush})`);
        g.addColorStop(1, "rgba(239, 68, 68, 0)");
        c.fillStyle = g;
        c.fillRect(x - 30, 120, 60, 60);
      }
    }

    this.drawEye(EYE_X[0], s, blink, gx, gy);
    this.drawEye(EYE_X[1], s, blink, gx, gy);
    if (this.glasses) this.drawGlasses(expr);
    if (this.eyebrows) this.drawBrows(s);
    if (s.sweat) this.drawSweat();
    if (s.vein) this.drawVein();
    this.drawMouth(s.mouth, mo);
    this.texture.needsUpdate = true;
  }

  private drawEye(x: number, s: FaceShape, blink: boolean, gx: number, gy: number): void {
    const c = this.ctx;
    const open = blink ? 0 : s.eye;
    if (open < 0.25) {
      // Closed: a happy arch when beaming, otherwise a squeezed line
      c.strokeStyle = INK;
      c.lineWidth = 8;
      c.beginPath();
      const arch = s.mouth === "grin" && !blink ? -14 : s.mouth === "wince" ? 0 : 6;
      c.moveTo(x - 20, EYE_Y + (arch < 0 ? 6 : 0));
      c.quadraticCurveTo(x, EYE_Y + arch, x + 20, EYE_Y + (arch < 0 ? 6 : 0));
      if (s.mouth === "wince") {
        const inward = x < 128 ? 1 : -1;
        c.moveTo(x - 18 * inward, EYE_Y - 12);
        c.lineTo(x + 16 * inward, EYE_Y);
        c.lineTo(x - 18 * inward, EYE_Y + 12);
      }
      c.stroke();
      return;
    }

    const rx = 21 * Math.min(1.12, 0.9 + open * 0.1);
    const ry = 25 * open;
    c.save();
    c.beginPath();
    c.ellipse(x, EYE_Y, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = "#ffffff";
    c.fill();
    c.clip();
    if (s.pupil > 0) {
      const px = x + gx * 9;
      const py = EYE_Y - gy * 8;
      c.fillStyle = INK;
      c.beginPath();
      c.arc(px, py, 12.5 * s.pupil, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(px - 4 * s.pupil, py - 5 * s.pupil, 4 * s.pupil, 0, Math.PI * 2);
      c.fill();
    } else {
      // Seeing spirals
      c.strokeStyle = INK;
      c.lineWidth = 4;
      c.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.3) {
        const r = a * 1.15;
        c.lineTo(x + Math.cos(a) * r, EYE_Y + Math.sin(a) * r);
      }
      c.stroke();
    }
    c.restore();
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(x, EYE_Y, rx, ry, 0, 0, Math.PI * 2);
    c.stroke();
  }

  private drawBrows(s: FaceShape): void {
    const c = this.ctx;
    const [lh, ld, rh, rd] = s.brows;
    c.strokeStyle = this.browColor;
    c.lineWidth = 11;
    c.beginPath();
    c.moveTo(64, 74 + lh - ld * 0.35);
    c.quadraticCurveTo(86, 66 + lh, 108, 76 + lh + ld * 0.75);
    c.moveTo(192, 74 + rh - rd * 0.35);
    c.quadraticCurveTo(170, 66 + rh, 148, 76 + rh + rd * 0.75);
    c.stroke();
  }

  private drawGlasses(expr: Expression): void {
    const c = this.ctx;
    c.save();
    c.translate(128, EYE_Y);
    c.rotate(expr === "angry" || expr === "rage" || expr === "pain" ? 0.12 : 0.03);
    c.strokeStyle = "#0f172a";
    c.lineWidth = 7;
    c.fillStyle = "rgba(224, 242, 254, 0.25)";
    for (const x of [-72, 10]) {
      c.beginPath();
      c.roundRect(x, -31, 62, 62, 16);
      c.fill();
      c.stroke();
    }
    c.beginPath();
    c.moveTo(-10, -2);
    c.lineTo(10, -2);
    c.stroke();
    c.restore();
  }

  private drawSweat(): void {
    const c = this.ctx;
    c.fillStyle = "#38bdf8";
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(214, 60);
    c.quadraticCurveTo(232, 90, 214, 98);
    c.quadraticCurveTo(196, 90, 214, 60);
    c.fill();
    c.stroke();
  }

  private drawVein(): void {
    const c = this.ctx;
    c.strokeStyle = "#dc2626";
    c.lineWidth = 6;
    c.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      c.moveTo(206 + sx * 4, 52 + sy * 14);
      c.quadraticCurveTo(206 + sx * 4, 52 + sy * 4, 206 + sx * 14, 52 + sy * 4);
    }
    c.stroke();
  }

  private drawMouth(shape: FaceShape["mouth"], open: number): void {
    const c = this.ctx;
    const y = 182;
    c.strokeStyle = INK;
    c.lineWidth = 7;
    c.fillStyle = "#7f1d1d";

    if (shape === "shout" || shape === "o" || open > 0.1) {
      const big = shape === "shout" ? 1.25 : shape === "o" ? 0.85 : 0.75;
      const w = (shape === "o" ? 15 : 27) * big;
      const h = shape === "o" && open <= 0.1 ? 17 : 8 + 17 * big * Math.max(open, shape === "shout" ? 0.75 : 0.2);
      c.beginPath();
      c.ellipse(128, y, w, h, 0, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.clip();
      if (shape !== "o") {
        c.fillStyle = "#ffffff";
        c.fillRect(128 - w, y - h - 2, w * 2, h * 0.5);
      }
      c.fillStyle = "#f87171";
      c.beginPath();
      c.ellipse(128, y + h * 0.85, w * 0.6, h * 0.5, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
      c.beginPath();
      c.ellipse(128, y, w, h, 0, 0, Math.PI * 2);
      c.stroke();
      return;
    }

    c.beginPath();
    switch (shape) {
      case "smirk":
        c.moveTo(102, 182);
        c.quadraticCurveTo(132, 196, 160, 170);
        c.moveTo(154, 164);
        c.quadraticCurveTo(164, 166, 166, 176);
        break;
      case "wobble":
        c.moveTo(98, 186);
        c.quadraticCurveTo(108, 174, 118, 184);
        c.quadraticCurveTo(128, 194, 138, 184);
        c.quadraticCurveTo(148, 174, 158, 186);
        break;
      case "grin":
        c.moveTo(92, 168);
        c.quadraticCurveTo(128, 180, 164, 168);
        c.quadraticCurveTo(158, 208, 128, 208);
        c.quadraticCurveTo(98, 208, 92, 168);
        c.closePath();
        c.fill();
        break;
      case "grit":
      case "wince": {
        const w = shape === "grit" ? 34 : 26;
        c.fillStyle = "#ffffff";
        c.roundRect(128 - w, 170, w * 2, 24, 9);
        c.fill();
        for (let x = -w + 13; x < w - 4; x += 13) {
          c.moveTo(128 + x, 171);
          c.lineTo(128 + x, 193);
        }
        break;
      }
      default:
        c.moveTo(106, 184);
        c.lineTo(150, 184);
    }
    c.stroke();
  }
}
