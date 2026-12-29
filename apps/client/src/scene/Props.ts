// apps/client/src/scene/Props.ts

import type { ThemeConfig } from "@shared/types/theme";
import * as THREE from "three";
import { MeshKit } from "./MeshKit";

type TargetProp = ThemeConfig["terminology"]["targetTypes"]["silo"]["prop"];

function shirtGeometry(size: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0.95);
  s.quadraticCurveTo(0, 0.74, 0.2, 0.95);
  s.lineTo(0.5, 0.86);
  s.lineTo(1.0, 0.42);
  s.lineTo(0.78, 0.12);
  s.lineTo(0.55, 0.3);
  s.lineTo(0.58, -0.95);
  s.lineTo(-0.58, -0.95);
  s.lineTo(-0.55, 0.3);
  s.lineTo(-0.78, 0.12);
  s.lineTo(-1.0, 0.42);
  s.lineTo(-0.5, 0.86);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.scale(size, 1, size);
  return geo;
}

/** The clothing that stands in for the world's cities, silos and submarines. */
export function buildTargetProp(
  prop: TargetProp,
  radius: number,
  primary: string,
  trim: string,
): THREE.Group {
  const kit = new MeshKit();
  const r = radius;
  switch (prop) {
    case "tshirt": {
      // Extruded shapes are unindexed, so the shirt is its own bake
      const shirt = new MeshKit()
        .add(shirtGeometry(r * 1.02), primary, { at: [0, 0.03, 0], ink: 0.035 })
        .build();
      kit
        .add(new THREE.TorusGeometry(r * 0.2, 0.03, 6, 14, Math.PI), trim, {
          at: [0, 0.16, -r * 0.94],
          rot: [Math.PI / 2, 0, 0],
          ink: 0,
        })
        .add(new THREE.CylinderGeometry(r * 0.24, r * 0.24, 0.02, 18), trim, { at: [0, 0.155, -r * 0.1], ink: 0 })
        .add(new THREE.CylinderGeometry(r * 0.13, r * 0.13, 0.025, 18), primary, { at: [0, 0.158, -r * 0.1], ink: 0 });
      const g = kit.build();
      g.add(shirt);
      return g;
    }
    case "towel":
      for (let i = 0; i < 3; i += 1) {
        kit.add(new THREE.BoxGeometry(r * 1.7, 0.09, r * 1.15), i === 1 ? trim : primary, {
          at: [0, 0.05 + i * 0.1, i * 0.02],
          rot: [0, (i - 1) * 0.03, 0],
        });
      }
      kit
        .add(new THREE.BoxGeometry(r * 0.12, 0.012, r * 1.16), trim, { at: [r * 0.6, 0.3, 0.04], ink: 0 })
        .add(new THREE.BoxGeometry(r * 0.12, 0.012, r * 1.16), trim, { at: [-r * 0.6, 0.3, 0.04], ink: 0 });
      break;
    case "socks":
      for (const side of [-1, 1]) {
        kit
          .add(new THREE.SphereGeometry(r * 0.62, 14, 10), "#f8fafc", {
            at: [side * r * 0.42, r * 0.5, 0],
            rot: [0, side * 0.3, 0],
            scale: [0.82, 0.8, 1.15],
          })
          .add(new THREE.TorusGeometry(r * 0.5, r * 0.09, 8, 18), primary, {
            at: [side * r * 0.42, r * 0.5, r * 0.18],
            scale: [0.86, 0.84, 1],
            ink: 0,
          });
      }
      break;
    case "shoe":
      kit
        .add(new THREE.CapsuleGeometry(r * 0.42, r * 1.05, 5, 12), "#f8fafc", {
          at: [0, 0.075, 0],
          rot: [Math.PI / 2, 0, 0],
          scale: [1, 1, 0.42],
        })
        .add(new THREE.CapsuleGeometry(r * 0.36, r * 0.75, 5, 12), primary, {
          at: [0, 0.17, r * 0.06],
          rot: [Math.PI / 2 + 0.12, 0, 0],
          scale: [1, 1, 0.8],
        })
        .add(new THREE.CylinderGeometry(r * 0.34, r * 0.38, 0.22, 12), primary, { at: [0, 0.28, -r * 0.48] })
        .add(new THREE.CylinderGeometry(r * 0.26, r * 0.26, 0.02, 12), "#0f172a", { at: [0, 0.396, -r * 0.48], ink: 0 });
      for (let i = 0; i < 3; i += 1) {
        kit.add(new THREE.BoxGeometry(r * 0.5, 0.025, 0.03), trim, {
          at: [0, 0.31 - i * 0.03, -r * 0.05 + i * r * 0.24],
          rot: [0.3, 0, 0],
          ink: 0,
        });
      }
      break;
    case "parka":
      kit
        .add(new THREE.CapsuleGeometry(r * 0.52, r * 0.55, 6, 14), primary, {
          at: [0, 0.16, 0.08],
          rot: [Math.PI / 2, 0, 0],
          scale: [1.15, 1, 0.34],
        })
        .add(new THREE.CapsuleGeometry(r * 0.19, r * 0.6, 5, 10), primary, { at: [-r * 0.78, 0.13, 0], rot: [Math.PI / 2, 0, -0.45] })
        .add(new THREE.CapsuleGeometry(r * 0.19, r * 0.6, 5, 10), primary, { at: [r * 0.78, 0.13, 0], rot: [Math.PI / 2, 0, 0.45] })
        .add(new THREE.TorusGeometry(r * 0.33, r * 0.12, 8, 18), trim, { at: [0, 0.2, -r * 0.8], rot: [Math.PI / 2 - 0.3, 0, 0] })
        .add(new THREE.BoxGeometry(0.05, 0.02, r * 1.25), trim, { at: [0, 0.35, 0.1], ink: 0 });
      break;
    case "beanie":
      kit
        .add(new THREE.SphereGeometry(r * 0.95, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), primary, { at: [0, 0.05, 0] })
        .add(new THREE.TorusGeometry(r * 0.9, r * 0.16, 8, 22), trim, { at: [0, 0.07, 0], rot: [Math.PI / 2, 0, 0] })
        .add(new THREE.SphereGeometry(r * 0.26, 10, 8), trim, { at: [0, r * 1.02, 0] });
      break;
    case "duffel":
      kit
        .add(new THREE.CapsuleGeometry(r * 0.46, r * 0.9, 6, 14), primary, { at: [0, r * 0.46, 0], rot: [0, 0, Math.PI / 2] })
        .add(new THREE.TorusGeometry(r * 0.28, 0.03, 8, 16, Math.PI), trim, { at: [0, r * 0.86, 0], ink: 0.012 })
        .add(new THREE.CylinderGeometry(r * 0.475, r * 0.475, r * 0.12, 16), trim, { at: [-r * 0.45, r * 0.46, 0], rot: [0, 0, Math.PI / 2], ink: 0 })
        .add(new THREE.CylinderGeometry(r * 0.475, r * 0.475, r * 0.12, 16), trim, { at: [r * 0.45, r * 0.46, 0], rot: [0, 0, Math.PI / 2], ink: 0 });
      break;
  }
  return kit.build();
}

/** A boxy monitor. When worn, the front is an empty frame with teeth of glass. */
export function buildMonitor(screen: THREE.Material, worn: boolean): THREE.Group {
  const group = new THREE.Group();
  const shell = "#d6d3c4";
  if (!worn) {
    group.add(
      new MeshKit()
        .add(new THREE.BoxGeometry(1.06, 0.88, 0.5), shell, { at: [0, 0.44, 0.12] })
        .add(new THREE.BoxGeometry(0.74, 0.62, 0.5), shell, { at: [0, 0.42, -0.3] })
        .add(new THREE.BoxGeometry(0.86, 0.66, 0.02), "#1f2937", { at: [0, 0.47, 0.37], ink: 0 })
        .add(new THREE.BoxGeometry(0.08, 0.05, 0.04), "#84cc16", { at: [0.42, 0.07, 0.38], ink: 0 })
        .build(),
    );
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.58), screen);
    glass.position.set(0, 0.47, 0.385);
    group.add(glass);
    return group;
  }

  const kit = new MeshKit()
    .add(new THREE.BoxGeometry(0.98, 0.09, 0.7), shell, { at: [0, 0.44, 0.02] })
    .add(new THREE.BoxGeometry(0.98, 0.09, 0.7), shell, { at: [0, -0.4, 0.02] })
    .add(new THREE.BoxGeometry(0.09, 0.92, 0.7), shell, { at: [-0.45, 0.02, 0.02] })
    .add(new THREE.BoxGeometry(0.09, 0.92, 0.7), shell, { at: [0.45, 0.02, 0.02] })
    .add(new THREE.BoxGeometry(0.66, 0.6, 0.34), shell, { at: [0, 0.02, -0.46] });
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    kit.add(new THREE.ConeGeometry(0.06, 0.13 + (i % 3) * 0.05, 4), "#bbf7d0", {
      at: [Math.cos(a) * 0.38, 0.02 + Math.sin(a) * 0.35, 0.36],
      rot: [0, 0, a + Math.PI / 2],
      ink: 0.008,
    });
  }
  group.add(kit.build());
  return group;
}

/** An aluminium lawn chair with webbing. */
function addChair(kit: MeshKit, x: number, y: number, z: number): void {
  const metal = "#cbd5e1";
  for (const side of [-1, 1]) {
    kit
      .add(new THREE.CylinderGeometry(0.025, 0.025, 0.78, 6), metal, { at: [x + side * 0.4, y + 0.3, z + 0.05], rot: [0.55, 0, 0], ink: 0.01 })
      .add(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6), metal, { at: [x + side * 0.4, y + 0.55, z - 0.16], rot: [-0.42, 0, 0], ink: 0.01 });
  }
  for (let i = 0; i < 4; i += 1) {
    kit
      .add(new THREE.BoxGeometry(0.8, 0.025, 0.12), i % 2 ? "#f8fafc" : "#16a34a", { at: [x, y + 0.3, z - 0.18 + i * 0.16], ink: 0.008 })
      .add(new THREE.BoxGeometry(0.8, 0.12, 0.025), i % 2 ? "#f8fafc" : "#16a34a", { at: [x, y + 0.5 + i * 0.16, z - 0.24 - i * 0.07], rot: [-0.42, 0, 0], ink: 0.008 });
  }
}

export const PAVILION = { Z: -17.2, DECK_Y: 1.75, SPACING: 2.5 } as const;

/** The spectators' deck beyond the back fence. */
export function buildPavilion(seatXs: readonly number[]): THREE.Group {
  const kit = new MeshKit();
  const width = Math.max(8, seatXs.length * PAVILION.SPACING + 1.6);
  const { Z, DECK_Y } = PAVILION;
  for (let i = 0; i < 6; i += 1) {
    kit.add(new THREE.BoxGeometry(width, 0.16, 0.6), i % 2 ? "#a16207" : "#b45309", { at: [0, DECK_Y - 0.08, Z - 1.5 + i * 0.6], ink: 0.015 });
  }
  for (const x of [-width / 2 + 0.2, 0, width / 2 - 0.2]) {
    for (const z of [Z - 1.6, Z + 1.5]) {
      kit.add(new THREE.BoxGeometry(0.22, DECK_Y, 0.22), "#78350f", { at: [x, DECK_Y / 2 - 0.1, z] });
    }
    kit.add(new THREE.BoxGeometry(0.16, 3.6, 0.16), "#f1f5f9", { at: [x, DECK_Y + 1.8, Z - 1.75] });
  }
  // Snow-dusted lean-to roof, held back so it never hides a face
  kit
    .add(new THREE.BoxGeometry(width + 0.8, 0.14, 1.9), "#166534", { at: [0, DECK_Y + 3.75, Z - 2.3], rot: [-0.3, 0, 0] })
    .add(new THREE.BoxGeometry(width + 0.7, 0.12, 1.8), "#f8fafc", { at: [0, DECK_Y + 3.87, Z - 2.33], rot: [-0.3, 0, 0], ink: 0 })
    .add(new THREE.BoxGeometry(width, 2.2, 0.1), "#e7e5e4", { at: [0, DECK_Y + 1.1, Z - 1.85] });
  for (const x of seatXs) addChair(kit, x, DECK_Y, Z - 0.1);
  return kit.build();
}

/** Bare hills and pines beyond the fence, baked into a single mesh. */
export function buildBackdrop(): THREE.Group {
  const kit = new MeshKit();
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 26; i += 1) {
    const side = i % 3;
    const j = (i * 7919) % 100 / 100;
    const k = (i * 104729) % 100 / 100;
    if (side === 0) spots.push([-24 - j * 12, -20 + k * 34, 1.2 + j]);
    else if (side === 1) spots.push([24 + j * 12, -20 + k * 34, 1.1 + k]);
    else spots.push([(k < 0.5 ? -1 : 1) * (9 + j * 24), -23 - k * 12, 1.4 + j]);
  }
  for (const [x, z, s] of spots) {
    kit.add(new THREE.CylinderGeometry(0.16 * s, 0.22 * s, 1.1 * s, 6), "#57341c", { at: [x, 0.5 * s, z], ink: 0 });
    for (let t = 0; t < 3; t += 1) {
      const r = (1.35 - t * 0.36) * s;
      kit
        .add(new THREE.ConeGeometry(r, 1.55 * s, 8), "#1f5138", { at: [x, (1.6 + t * 0.95) * s, z], ink: 0.05 })
        .add(new THREE.ConeGeometry(r * 0.62, 0.72 * s, 8), "#f1f5f9", { at: [x, (2.03 + t * 0.95) * s, z], ink: 0 });
    }
  }
  return kit.build(false);
}
