// apps/client/src/scene/MeshKit.ts

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { getToonGradientMap } from "./ToonMaterials";

export interface PartTransform {
  readonly at?: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  /** Ink outline thickness in local units; 0 for none. */
  readonly ink?: number;
}

let paintedMaterial: THREE.MeshToonMaterial | null = null;
let inkMaterial: THREE.MeshBasicMaterial | null = null;

function getPaintedMaterial(): THREE.MeshToonMaterial {
  paintedMaterial ??= new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: getToonGradientMap(),
  });
  return paintedMaterial;
}

function getInkMaterial(): THREE.MeshBasicMaterial {
  inkMaterial ??= new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.BackSide });
  return inkMaterial;
}

/**
 * Collects simple shapes and bakes them into one toon mesh plus one ink hull.
 * A detailed kid costs two draw calls per joint instead of two per shape, which
 * is what lets fourteen of them share a court on a phone.
 */
export class MeshKit {
  private readonly fills: THREE.BufferGeometry[] = [];
  private readonly inks: THREE.BufferGeometry[] = [];

  public add(geometry: THREE.BufferGeometry, color: string, t: PartTransform = {}): this {
    const count = geometry.getAttribute("position").count;
    const c = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) c.toArray(colors, i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(t.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(t.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(t.scale ?? [1, 1, 1])),
    );
    geometry.applyMatrix4(matrix);

    const ink = t.ink ?? 0.02;
    if (ink > 0) {
      const hull = geometry.clone();
      hull.computeBoundingBox();
      const center = hull.boundingBox!.getCenter(new THREE.Vector3());
      const pos = hull.getAttribute("position") as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i += 1) {
        v.fromBufferAttribute(pos, i).sub(center);
        const len = v.length() || 1;
        v.multiplyScalar((len + ink) / len).add(center);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      this.inks.push(hull);
    }
    this.fills.push(geometry);
    return this;
  }

  public build(castShadow = true): THREE.Group {
    const group = new THREE.Group();
    if (this.fills.length > 0) {
      const mesh = new THREE.Mesh(mergeGeometries(this.fills), getPaintedMaterial());
      mesh.castShadow = castShadow;
      group.add(mesh);
    }
    if (this.inks.length > 0) {
      group.add(new THREE.Mesh(mergeGeometries(this.inks), getInkMaterial()));
    }
    for (const g of [...this.fills, ...this.inks]) g.dispose();
    this.fills.length = 0;
    this.inks.length = 0;
    return group;
  }
}
